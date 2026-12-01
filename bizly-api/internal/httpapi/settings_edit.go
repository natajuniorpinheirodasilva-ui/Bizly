package httpapi

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"bizly-api/internal/auth"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Settings that change: the business profile (owner/admin) and each person's own account and password.
// companies and users have no RLS: every query filters by the token's ids.

var companyCurrencies = map[string]bool{"BRL": true, "USD": true, "EUR": true, "GBP": true}

// companyInput uses the names the settings screen already sends.
type companyInput struct {
	Name            string `json:"name"`
	Email           string `json:"email"`
	Phone           string `json:"phone"`
	Address         string `json:"address"`
	Website         string `json:"website"`
	TaxID           string `json:"taxId"`
	Currency        string `json:"currency"`
	Timezone        string `json:"timezone"`
	DefaultDuration int    `json:"defaultDuration"`
}

func (in *companyInput) normalize() {
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Phone = strings.TrimSpace(in.Phone)
	in.Address = strings.TrimSpace(in.Address)
	in.Website = strings.TrimSpace(in.Website)
	in.TaxID = strings.TrimSpace(in.TaxID)
	in.Currency = strings.ToUpper(strings.TrimSpace(in.Currency))
	in.Timezone = strings.TrimSpace(in.Timezone)
}

func (in companyInput) validate() error {
	switch {
	case in.Name == "":
		return errCompanyNameRequired
	case utf8.RuneCountInString(in.Name) > 120:
		return errCompanyNameTooLong
	case in.Email != "" && !validEmail(in.Email):
		return errInvalidEmail
	case utf8.RuneCountInString(in.Phone) > 30, utf8.RuneCountInString(in.TaxID) > 30,
		utf8.RuneCountInString(in.Address) > 200, utf8.RuneCountInString(in.Website) > 200:
		return errCompanyFieldTooLong
	case !companyCurrencies[in.Currency]:
		return errInvalidCurrency
	case !validTimezone(in.Timezone):
		return errCompanyInvalidTimezone
	case in.DefaultDuration < minServiceDuration || in.DefaultDuration > maxServiceDuration:
		return errCompanyInvalidDuration
	}
	return nil
}

// validTimezone accepts IANA names ("America/Sao_Paulo") and UTC. "Local" would mean the server's zone.
func validTimezone(tz string) bool {
	if tz == "" || tz == "Local" {
		return false
	}
	_, err := time.LoadLocation(tz)
	return err == nil
}

// handleUpdateCompany: PUT /settings/company. Owner/admin, with an active subscription (see router).
func (s *Server) handleUpdateCompany(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	var in companyInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.normalize()
	if err := in.validate(); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}

	var c companyResponse
	err := s.db.QueryRow(r.Context(), `
		UPDATE companies
		SET name = $1, email = $2, phone = $3, address = $4, website = $5, tax_id = $6,
		    currency = $7, timezone = $8, default_duration_min = $9
		WHERE id = $10
		RETURNING name, email, phone, address, website, tax_id, currency, timezone, default_duration_min`,
		in.Name, nullIfEmpty(in.Email), nullIfEmpty(in.Phone), nullIfEmpty(in.Address), nullIfEmpty(in.Website),
		nullIfEmpty(in.TaxID), in.Currency, in.Timezone, in.DefaultDuration, claims.CompanyID).
		Scan(&c.Name, &c.Email, &c.Phone, &c.Address, &c.Website, &c.TaxID, &c.Currency, &c.Timezone, &c.DefaultDuration)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errCompanyNotFound)
		return
	}
	if err != nil {
		s.logger.Error("update company", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

type accountResponse struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Role  string `json:"role"`
}

// handleGetAccount: GET /settings/account, the logged-in person's own profile.
func (s *Server) handleGetAccount(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	a := accountResponse{Role: claims.Role} // role is fresh: requireAuth reads it from memberships
	err := s.db.QueryRow(r.Context(), "SELECT name, email FROM users WHERE id = $1", claims.Subject).Scan(&a.Name, &a.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errUserNotFound)
		return
	}
	if err != nil {
		s.logger.Error("get account", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

type accountInput struct {
	Name  string `json:"name"`
	Email string `json:"email"`
}

// handleUpdateAccount: PUT /settings/account. Anyone can change their own name and login email.
func (s *Server) handleUpdateAccount(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	var in accountInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	switch {
	case in.Name == "":
		writeError(w, http.StatusBadRequest, errAccountNameRequired)
		return
	case utf8.RuneCountInString(in.Name) > 120:
		writeError(w, http.StatusBadRequest, errAccountNameTooLong)
		return
	case !validEmail(in.Email):
		writeError(w, http.StatusBadRequest, errInvalidEmail)
		return
	}

	a := accountResponse{Role: claims.Role}
	err := s.db.QueryRow(r.Context(), "UPDATE users SET name = $1, email = $2 WHERE id = $3 RETURNING name, email",
		in.Name, in.Email, claims.Subject).Scan(&a.Name, &a.Email)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		writeError(w, http.StatusBadRequest, errUserEmailTaken)
		return
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errUserNotFound)
		return
	}
	if err != nil {
		s.logger.Error("update account", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

type passwordInput struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

// handleChangePassword: PUT /settings/account/password. Needs the current password, so a stolen session
// alone can't lock the owner out.
func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	var in passwordInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	// same rules as sign-up (bytes: the hash input has a 72-byte cap)
	if len(in.NewPassword) < 8 {
		writeError(w, http.StatusBadRequest, errPasswordTooShort)
		return
	}
	if len(in.NewPassword) > 72 {
		writeError(w, http.StatusBadRequest, errPasswordTooLong)
		return
	}

	ctx := r.Context()
	var hash string
	err := s.db.QueryRow(ctx, "SELECT password_hash FROM users WHERE id = $1", claims.Subject).Scan(&hash)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errUserNotFound)
		return
	}
	if err != nil {
		s.logger.Error("change password: load", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	if !auth.CheckPassword(hash, in.CurrentPassword) {
		writeError(w, http.StatusBadRequest, errAccountWrongPassword)
		return
	}
	newHash, err := auth.HashPassword(in.NewPassword)
	if err != nil {
		s.logger.Error("change password: hash", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	if _, err := s.db.Exec(ctx, "UPDATE users SET password_hash = $1 WHERE id = $2", newHash, claims.Subject); err != nil {
		s.logger.Error("change password: save", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	// whoever knew the old password is logged out everywhere else; this device stays in
	if _, err := s.revokeOtherSessions(ctx, claims.Subject, claims.ID); err != nil {
		s.logger.Error("change password: end other sessions", "err", err)
	}
	w.WriteHeader(http.StatusNoContent)
}
