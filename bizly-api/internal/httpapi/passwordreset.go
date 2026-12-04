package httpapi

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"bizly-api/internal/auth"
)

// "Forgot my password" without an e-mail service: the person asks support, the platform admin creates
// a one-time link (/reset/{token}, 24 h) and sends it by WhatsApp. Only the token's hash is stored;
// using it sets the new password and ends every session of that person.

const passwordResetTTL = 24 * time.Hour

// hashResetToken: password_resets.token_hash keeps the SHA-256 in hex.
func hashResetToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

// handleAdminPasswordReset: POST /admin/password-reset {"email", "reason"} → {"token", "name", "expiresAt"}.
func (s *Server) handleAdminPasswordReset(w http.ResponseWriter, r *http.Request, adminEmail string) {
	var in struct {
		Email  string `json:"email"`
		Reason string `json:"reason"`
	}
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Reason = strings.TrimSpace(in.Reason)
	if n := utf8.RuneCountInString(in.Reason); n < 3 || n > 500 {
		writeError(w, http.StatusBadRequest, errAdminReason)
		return
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		s.logger.Error("password reset: random", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	expires := time.Now().Add(passwordResetTTL)

	ctx := r.Context()
	var userID, name string
	var companyID *string
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT u.id, u.name, (SELECT m.company_id::text FROM memberships m WHERE m.user_id = u.id LIMIT 1)
			FROM users u WHERE u.email = $1`, in.Email).Scan(&userID, &name, &companyID)
		if err != nil {
			return err
		}
		// a new link replaces any older one still open
		if _, err := tx.Exec(ctx, "DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL", userID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
			hashResetToken(token), userID, expires)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errAdminUserNotFound)
		return
	}
	if err != nil {
		s.logger.Error("password reset: create", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	s.audit(ctx, adminEmail, "password_reset_link", companyID,
		map[string]any{"user_email": in.Email, "reason": in.Reason}, s.clientIP(r))
	writeJSON(w, http.StatusCreated, map[string]any{"token": token, "name": name, "expiresAt": expires})
}

// resetFor finds the person behind an open link (locks it when changing the password).
func resetFor(r *http.Request, tx pgx.Tx, lock bool) (userID, name string, err error) {
	q := `SELECT u.id, u.name FROM password_resets p JOIN users u ON u.id = p.user_id
		WHERE p.token_hash = $1 AND p.used_at IS NULL AND p.expires_at > now()`
	if lock {
		q += " FOR UPDATE OF p"
	}
	err = tx.QueryRow(r.Context(), q, hashResetToken(r.PathValue("token"))).Scan(&userID, &name)
	return userID, name, err
}

// handleGetPasswordReset: GET /password-reset/{token} → {"name"} so the page can greet the person.
func (s *Server) handleGetPasswordReset(w http.ResponseWriter, r *http.Request) {
	if !s.loginByIP.allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, errTooManyAttempts)
		return
	}
	var name string
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		var err error
		_, name, err = resetFor(r, tx, false)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errPasswordResetInvalid)
		return
	}
	if err != nil {
		s.logger.Error("password reset: load", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"name": name})
}

// handlePasswordReset: POST /password-reset/{token} {"password"} → 204; signs the person out everywhere.
func (s *Server) handlePasswordReset(w http.ResponseWriter, r *http.Request) {
	if !s.loginByIP.allow(s.clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, errTooManyAttempts)
		return
	}
	var in struct {
		Password string `json:"password"`
	}
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if len(in.Password) < 8 {
		writeError(w, http.StatusBadRequest, errPasswordTooShort)
		return
	}
	if len(in.Password) > 72 {
		writeError(w, http.StatusBadRequest, errPasswordTooLong)
		return
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		s.logger.Error("password reset: hash", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	ctx := r.Context()
	err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		userID, _, err := resetFor(r, tx, true)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "UPDATE users SET password_hash = $1 WHERE id = $2", hash, userID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "UPDATE password_resets SET used_at = now() WHERE token_hash = $1", hashResetToken(r.PathValue("token"))); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", userID)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, errPasswordResetInvalid)
		return
	}
	if err != nil {
		s.logger.Error("password reset: save", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
