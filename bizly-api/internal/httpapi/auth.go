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

type registerRequest struct {
	CompanyName string `json:"company_name"`
	Name        string `json:"name"`
	Email       string `json:"email"`
	Password    string `json:"password"`
	Locale      string `json:"locale"` // optional; unsupported values fall back to "en"
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Remember bool   `json:"remember"` // keep the cookie after the browser closes (up to the session's 7 days)
}

type userResponse struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Email     string `json:"email"`
	Role      string `json:"role"`
	CompanyID string `json:"company_id"`
	Locale    string `json:"locale"`
	// only filled by GET /auth/me, for the header
	CompanyName string `json:"company_name,omitempty"`
}

type updateMeRequest struct {
	Locale string `json:"locale"`
}

type loginResponse struct {
	AccessToken string       `json:"access_token"`
	TokenType   string       `json:"token_type"`
	User        userResponse `json:"user"`
}

var dummyHash, _ = auth.HashPassword("dummy-password-for-timing")

const tokenTTL = 7 * 24 * time.Hour

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	// role is fresh (requireAuth reads it from memberships); name and locale are read here
	user := userResponse{ID: claims.Subject, Role: claims.Role, CompanyID: claims.CompanyID}
	// users and companies have no RLS: both filtered by the token's ids
	err := s.db.QueryRow(r.Context(), `
		SELECT u.name, u.email, u.locale, c.name
		FROM users u, companies c
		WHERE u.id = $1 AND c.id = $2`, claims.Subject, claims.CompanyID).
		Scan(&user.Name, &user.Email, &user.Locale, &user.CompanyName)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errUserNotFound)
		return
	}
	if err != nil {
		s.logger.Error("me: select user", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	writeJSON(w, http.StatusOK, user)
}

// handleUpdateMe changes the logged user's own preferences (for now, only the language).
func (s *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	var req updateMeRequest
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if !supportedLocales[req.Locale] {
		writeError(w, http.StatusBadRequest, errInvalidLocale)
		return
	}

	// users has no RLS; the WHERE on the token's subject is what scopes this update
	tag, err := s.db.Exec(r.Context(), "UPDATE users SET locale = $1 WHERE id = $2", req.Locale, claims.Subject)
	if err != nil {
		s.logger.Error("me: update locale", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, errUserNotFound)
		return
	}

	s.handleMe(w, r)
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req registerRequest

	// sign-ups hash a password and create a company: limited per IP
	if !s.signupByIP.allow(s.clientIP(r)) {
		w.Header().Set("Retry-After", "3600")
		writeError(w, http.StatusTooManyRequests, errTooManyAttempts)
		return
	}

	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}

	req.Name = strings.TrimSpace(req.Name)
	req.CompanyName = strings.TrimSpace(req.CompanyName)
	req.Email = strings.TrimSpace(strings.ToLower(req.Email))

	if req.Name == "" || req.CompanyName == "" {
		writeError(w, http.StatusBadRequest, errSignupNameRequired)
		return
	}

	if utf8.RuneCountInString(req.CompanyName) > 120 || utf8.RuneCountInString(req.Name) > 120 {
		writeError(w, http.StatusBadRequest, errSignupNameTooLong)
		return
	}

	if len(req.Password) < 8 {
		writeError(w, http.StatusBadRequest, errPasswordTooShort)
		return
	}
	if len(req.Password) > 72 {
		writeError(w, http.StatusBadRequest, errPasswordTooLong)
		return
	}

	if !validEmail(req.Email) {
		writeError(w, http.StatusBadRequest, errInvalidEmail)
		return
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		s.logger.Error("register: hash password", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		s.logger.Error("register: begin tx", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var companyID string

	err = tx.QueryRow(ctx, "INSERT INTO companies (name, slug) VALUES ($1, $2) RETURNING id", req.CompanyName, makeSlug(req.CompanyName)).Scan(&companyID)
	if err != nil {
		s.logger.Error("register: insert company", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	var userID string

	err = tx.QueryRow(ctx, "INSERT INTO users (name, email, password_hash, locale) VALUES ($1, $2, $3, $4) RETURNING id",
		req.Name, req.Email, hash, normalizeLocale(req.Locale)).Scan(&userID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusBadRequest, errUserEmailTaken)
			return
		}

		s.logger.Error("register: insert user", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	_, err = tx.Exec(ctx, "INSERT INTO memberships (company_id, user_id, role) VALUES ($1, $2, 'OWNER')", companyID, userID)
	if err != nil {
		s.logger.Error("register: insert membership", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO subscriptions (company_id, plan_id, status, trial_ends_at)
		VALUES ($1, $2, 'TRIALING', now() + make_interval(days => $3))`,
		companyID, trialPlanID, trialDays)
	if err != nil {
		s.logger.Error("register: insert subscription", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	// default opening hours (Mon–Fri 9–18, Sat 9–13): one step less before the booking link can go on;
	// business_hours has RLS, so the insert runs scoped to the new company
	_, err = tx.Exec(ctx, "SELECT set_config('app.company_id', $1, true)", companyID)
	if err == nil {
		_, err = tx.Exec(ctx, `
			INSERT INTO business_hours (company_id, day_of_week, opens_at, closes_at)
			SELECT $1, d, '09:00', CASE WHEN d = 6 THEN time '13:00' ELSE time '18:00' END
			FROM generate_series(1, 6) AS d`, companyID)
	}
	if err != nil {
		s.logger.Error("register: default business hours", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	if err := tx.Commit(ctx); err != nil {
		s.logger.Error("register: commit new account", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"message": "Account created"})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req loginRequest

	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}

	req.Email = strings.TrimSpace(strings.ToLower(req.Email))

	// before checking the password: guessing is limited per account and per IP, and every check
	// costs a hash (~27 ms, 19 MiB)
	if !s.loginByIP.allow(s.clientIP(r)) || !s.loginByEmail.allow(req.Email) {
		w.Header().Set("Retry-After", "900")
		writeError(w, http.StatusTooManyRequests, errTooManyAttempts)
		return
	}

	ctx := r.Context()

	var userID, name, passwordHash, locale string
	err := s.db.QueryRow(ctx, "SELECT id, name, password_hash, locale FROM users WHERE email = $1", req.Email).Scan(&userID, &name, &passwordHash, &locale)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// prevents timing attacks
			auth.CheckPassword(dummyHash, req.Password)
			writeError(w, http.StatusUnauthorized, errInvalidCredentials)

			return
		}

		s.logger.Error("login: select user", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	if !auth.CheckPassword(passwordHash, req.Password) {
		writeError(w, http.StatusUnauthorized, errInvalidCredentials)
		return
	}
	// hashes made with older params are replaced now that we have the password (best effort)
	if auth.NeedsRehash(passwordHash) {
		if newHash, err := auth.HashPassword(req.Password); err == nil {
			if _, err := s.db.Exec(ctx, "UPDATE users SET password_hash = $1 WHERE id = $2", newHash, userID); err != nil {
				s.logger.Error("login: rehash password", "err", err)
			}
		}
	}

	var companyID, role string
	err = s.db.QueryRow(ctx, "SELECT company_id, role FROM memberships WHERE user_id = $1 AND removed_at IS NULL ORDER BY created_at LIMIT 1", userID).Scan(&companyID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		// right password, but the user was removed from their business
		writeError(w, http.StatusForbidden, errNoCompany)
		return
	}
	if err != nil {
		s.logger.Error("login: select company and role", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	user := userResponse{ID: userID, Name: name, Email: req.Email, Role: role, CompanyID: companyID, Locale: locale}
	// the browser keeps the token in an HttpOnly cookie; the body still has it for other clients
	token, err := s.startSession(ctx, w, r, user, req.Remember)
	if err != nil {
		s.logger.Error("login: start session", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	writeJSON(w, http.StatusOK, loginResponse{AccessToken: token, TokenType: "bearer", User: user})
}
