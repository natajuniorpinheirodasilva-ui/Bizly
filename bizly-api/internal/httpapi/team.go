package httpapi

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"bizly-api/internal/auth"
	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// Team: the owner/admins invite professionals with a link (sent by them, e.g. on WhatsApp).
// users, memberships and invitations have no RLS; every query filters by company id.

const invitationTTL = 7 * 24 * time.Hour

var teamRoles = map[string]bool{"ADMIN": true, "STAFF": true}

type teamMember struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Email    string    `json:"email"`
	Role     string    `json:"role"`
	JoinedAt time.Time `json:"joined_at"`
	// share of each completed appointment's price, 0–100
	CommissionPercent float64 `json:"commission_percent"`
}

type teamInvitation struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Role      string    `json:"role"`
	ExpiresAt time.Time `json:"expires_at"`
}

type teamResponse struct {
	Members     []teamMember     `json:"members"`
	Invitations []teamInvitation `json:"invitations"`
	MaxStaff    *int             `json:"max_staff"` // null = unlimited
}

// newInviteToken returns the token for the link and the hash stored in the database.
// Only the hash is kept: a leaked database doesn't give away usable links.
func newInviteToken() (token, hash string, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", "", err
	}
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, hashInviteToken(token), nil
}

func hashInviteToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// seatsInUse counts active members plus pending invitations: an invite reserves a seat.
func seatsInUse(ctx context.Context, q pgx.Tx, companyID string) (int, error) {
	var n int
	err := q.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM memberships WHERE company_id = $1 AND removed_at IS NULL)
		     + (SELECT count(*) FROM invitations WHERE company_id = $1 AND accepted_at IS NULL AND expires_at > now())`,
		companyID).Scan(&n)
	return n, err
}

func planLimitError(max int) *httpError {
	return &httpError{
		status: http.StatusForbidden,
		err:    errTeamPlanLimit,
		detail: "Your plan allows up to " + strconv.Itoa(max) + " professionals",
		params: map[string]string{"max": strconv.Itoa(max)},
	}
}

func (s *Server) handleGetTeam(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	ctx := r.Context()

	resp := teamResponse{Members: []teamMember{}, Invitations: []teamInvitation{}}
	rows, err := s.db.Query(ctx, `
		SELECT u.id, u.name, u.email, m.role, m.created_at, m.commission_bps
		FROM memberships m JOIN users u ON u.id = m.user_id
		WHERE m.company_id = $1 AND m.removed_at IS NULL
		ORDER BY (m.role = 'OWNER') DESC, (m.role = 'ADMIN') DESC, u.name, u.id`, claims.CompanyID)
	if err == nil {
		resp.Members, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (teamMember, error) {
			var m teamMember
			var bps int
			err := row.Scan(&m.ID, &m.Name, &m.Email, &m.Role, &m.JoinedAt, &bps)
			m.CommissionPercent = bpsToPercent(bps)
			return m, err
		})
	}
	if err == nil {
		rows, err = s.db.Query(ctx, `
			SELECT id, email, role, expires_at FROM invitations
			WHERE company_id = $1 AND accepted_at IS NULL AND expires_at > now()
			ORDER BY created_at DESC`, claims.CompanyID)
	}
	if err == nil {
		resp.Invitations, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (teamInvitation, error) {
			var i teamInvitation
			err := row.Scan(&i.ID, &i.Email, &i.Role, &i.ExpiresAt)
			return i, err
		})
	}
	if err == nil {
		var sub subscriptionResponse
		if sub, err = s.loadSubscription(ctx, claims.CompanyID); err == nil {
			resp.MaxStaff = sub.MaxStaff
		} else if errors.Is(err, errNoSubscription) {
			err = nil
		}
	}
	if err != nil {
		s.logger.Error("get team", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

type inviteInput struct {
	Email string `json:"email"`
	Role  string `json:"role"`
}

// handleCreateInvitation returns the token once; the frontend turns it into the link to share.
func (s *Server) handleCreateInvitation(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)

	var in inviteInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	if !validEmail(in.Email) {
		writeError(w, http.StatusBadRequest, errInvalidEmail)
		return
	}
	if !teamRoles[in.Role] {
		writeError(w, http.StatusBadRequest, errTeamInvalidRole)
		return
	}

	token, hash, err := newInviteToken()
	if err != nil {
		s.logger.Error("invite: token", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	ctx := r.Context()
	var created teamInvitation
	err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		var exists, inThisCompany bool
		err := tx.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM users WHERE email = $1),
			       EXISTS (SELECT 1 FROM users u JOIN memberships m ON m.user_id = u.id
			               WHERE u.email = $1 AND m.company_id = $2 AND m.removed_at IS NULL)`,
			in.Email, claims.CompanyID).Scan(&exists, &inThisCompany)
		if err != nil {
			return err
		}
		if inThisCompany {
			return newHTTPError(http.StatusConflict, errTeamAlreadyMember)
		}
		if exists {
			// accounts belong to a single business for now
			return newHTTPError(http.StatusConflict, errTeamEmailInUse)
		}

		// a new invite to the same email replaces the previous one (and frees its seat)
		if _, err := tx.Exec(ctx, "DELETE FROM invitations WHERE company_id = $1 AND email = $2 AND accepted_at IS NULL",
			claims.CompanyID, in.Email); err != nil {
			return err
		}

		sub, err := s.loadSubscription(ctx, claims.CompanyID)
		if err != nil && !errors.Is(err, errNoSubscription) {
			return err
		}
		if sub.MaxStaff != nil {
			used, err := seatsInUse(ctx, tx, claims.CompanyID)
			if err != nil {
				return err
			}
			if used >= *sub.MaxStaff {
				return planLimitError(*sub.MaxStaff)
			}
		}

		return tx.QueryRow(ctx, `
			INSERT INTO invitations (company_id, email, role, token_hash, invited_by, expires_at)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id, email, role, expires_at`,
			claims.CompanyID, in.Email, in.Role, hash, claims.Subject, time.Now().Add(invitationTTL)).
			Scan(&created.ID, &created.Email, &created.Role, &created.ExpiresAt)
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("create invitation", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{"invitation": created, "token": token})
}

func (s *Server) handleDeleteInvitation(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	tag, err := s.db.Exec(r.Context(),
		"DELETE FROM invitations WHERE id = $1 AND company_id = $2 AND accepted_at IS NULL",
		r.PathValue("id"), claims.CompanyID)
	if isNotFound(err) || (err == nil && tag.RowsAffected() == 0) {
		writeError(w, http.StatusNotFound, errTeamInviteNotFound)
		return
	}
	if err != nil {
		s.logger.Error("delete invitation", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// checkMemberTarget refuses changes to oneself and to the owner, and finds the member.
func (s *Server) checkMemberTarget(ctx context.Context, companyID, actorID, targetID string) error {
	if targetID == actorID {
		return newHTTPError(http.StatusBadRequest, errTeamCannotChangeSelf)
	}
	var role string
	err := s.db.QueryRow(ctx,
		"SELECT role FROM memberships WHERE company_id = $1 AND user_id = $2 AND removed_at IS NULL",
		companyID, targetID).Scan(&role)
	if isNotFound(err) {
		return newHTTPError(http.StatusNotFound, errTeamMemberNotFound)
	}
	if err != nil {
		return err
	}
	if role == "OWNER" {
		return newHTTPError(http.StatusBadRequest, errTeamCannotChangeOwner)
	}
	return nil
}

type roleInput struct {
	Role string `json:"role"`
}

func (s *Server) handleUpdateMemberRole(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	target := r.PathValue("id")

	var in roleInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if !teamRoles[in.Role] {
		writeError(w, http.StatusBadRequest, errTeamInvalidRole)
		return
	}

	ctx := r.Context()
	err := s.checkMemberTarget(ctx, claims.CompanyID, claims.Subject, target)
	if err == nil {
		_, err = s.db.Exec(ctx,
			"UPDATE memberships SET role = $1 WHERE company_id = $2 AND user_id = $3 AND role <> 'OWNER' AND removed_at IS NULL",
			in.Role, claims.CompanyID, target)
	}
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("update member role", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleRemoveMember deactivates the membership: access ends now, appointment history keeps the name.
func (s *Server) handleRemoveMember(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	target := r.PathValue("id")

	ctx := r.Context()
	err := s.checkMemberTarget(ctx, claims.CompanyID, claims.Subject, target)
	if err == nil {
		err = database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx,
				"UPDATE memberships SET removed_at = now() WHERE company_id = $1 AND user_id = $2 AND role <> 'OWNER' AND removed_at IS NULL",
				claims.CompanyID, target); err != nil {
				return err
			}
			// removing the last professional who takes clients while online booking is on
			return ensureBookingReady(ctx, tx, claims.CompanyID, false)
		})
	}
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("remove member", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- public: the invited person opens the link ---

type invitationInfo struct {
	CompanyName string `json:"company_name"`
	Email       string `json:"email"`
	Role        string `json:"role"`
}

func (s *Server) handleGetInvitation(w http.ResponseWriter, r *http.Request) {
	var info invitationInfo
	err := s.db.QueryRow(r.Context(), `
		SELECT c.name, i.email, i.role
		FROM invitations i JOIN companies c ON c.id = i.company_id
		WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
		hashInviteToken(r.PathValue("token"))).Scan(&info.CompanyName, &info.Email, &info.Role)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errTeamInviteInvalid)
		return
	}
	if err != nil {
		s.logger.Error("get invitation", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, info)
}

type acceptInput struct {
	Name     string `json:"name"`
	Password string `json:"password"`
	Locale   string `json:"locale"`
}

// handleAcceptInvitation creates the account, joins the business and logs the person in.
func (s *Server) handleAcceptInvitation(w http.ResponseWriter, r *http.Request) {
	var in acceptInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	switch {
	case in.Name == "":
		writeError(w, http.StatusBadRequest, errTeamInviteNameRequired)
		return
	case utf8.RuneCountInString(in.Name) > 120:
		writeError(w, http.StatusBadRequest, errTeamInviteNameTooLong)
		return
	case len(in.Password) < 8:
		writeError(w, http.StatusBadRequest, errPasswordTooShort)
		return
	case len(in.Password) > 72:
		writeError(w, http.StatusBadRequest, errPasswordTooLong)
		return
	}

	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		s.logger.Error("accept invitation: hash", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	ctx := r.Context()
	user := userResponse{Name: in.Name, Locale: normalizeLocale(in.Locale)}
	err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		var inviteID string
		// FOR UPDATE: two clicks on the same link can't both use it
		err := tx.QueryRow(ctx, `
			SELECT id, company_id, email, role FROM invitations
			WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()
			FOR UPDATE`, hashInviteToken(r.PathValue("token"))).
			Scan(&inviteID, &user.CompanyID, &user.Email, &user.Role)
		if errors.Is(err, pgx.ErrNoRows) {
			return newHTTPError(http.StatusNotFound, errTeamInviteInvalid)
		}
		if err != nil {
			return err
		}

		var exists bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)", user.Email).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return newHTTPError(http.StatusConflict, errTeamEmailInUse)
		}

		// the plan may have changed since the invite: check the seat again (this invite counts as used)
		sub, err := s.loadSubscription(ctx, user.CompanyID)
		if err != nil && !errors.Is(err, errNoSubscription) {
			return err
		}
		if sub.MaxStaff != nil {
			var members int
			if err := tx.QueryRow(ctx, "SELECT count(*) FROM memberships WHERE company_id = $1 AND removed_at IS NULL",
				user.CompanyID).Scan(&members); err != nil {
				return err
			}
			if members >= *sub.MaxStaff {
				return planLimitError(*sub.MaxStaff)
			}
		}

		if err := tx.QueryRow(ctx,
			"INSERT INTO users (name, email, password_hash, locale) VALUES ($1, $2, $3, $4) RETURNING id",
			user.Name, user.Email, hash, user.Locale).Scan(&user.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "INSERT INTO memberships (company_id, user_id, role) VALUES ($1, $2, $3)",
			user.CompanyID, user.ID, user.Role); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE invitations SET accepted_at = now() WHERE id = $1", inviteID)
		return err
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("accept invitation", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	token, err := s.startSession(ctx, w, r, user, true)
	if err != nil {
		s.logger.Error("accept invitation: start session", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusCreated, loginResponse{AccessToken: token, TokenType: "bearer", User: user})
}
