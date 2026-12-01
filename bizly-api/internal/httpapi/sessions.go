package httpapi

import (
	"context"
	"net"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"bizly-api/internal/auth"
)

// Login sessions (table sessions, migration 00009). The token says which session it belongs to (jti);
// requireAuth checks the session on every request, so logging out or changing the password takes
// effect right away instead of when the token expires.
//
// The browser gets the token in an HttpOnly cookie: scripts on the page can't read it, so an XSS can't
// steal the session. The frontend reaches the API through its own origin (Next rewrites /api/*), which
// keeps the cookie first-party and SameSite=Lax blocks it on cross-site requests.

const sessionCookie = "bizly_session"

// startSession records a session, signs its token and sets the cookie. persistent=false makes a
// browser-session cookie ("remember me" off); the session itself still ends after tokenTTL.
func (s *Server) startSession(ctx context.Context, w http.ResponseWriter, r *http.Request, user userResponse, persistent bool) (string, error) {
	expires := time.Now().Add(tokenTTL)
	var sessionID string
	err := s.db.QueryRow(ctx, `
		INSERT INTO sessions (user_id, expires_at, user_agent, ip) VALUES ($1, $2, $3, $4) RETURNING id`,
		user.ID, expires, truncate(r.UserAgent(), 200), clientIP(r)).Scan(&sessionID)
	if err != nil {
		return "", err
	}
	// old sessions of this user are removed now and then (no background job needed)
	if _, err := s.db.Exec(ctx, "DELETE FROM sessions WHERE user_id = $1 AND expires_at < now() - interval '30 days'", user.ID); err != nil {
		s.logger.Error("sessions: cleanup", "err", err)
	}

	token, err := auth.IssueToken(sessionID, user.ID, user.Email, user.Role, user.CompanyID, s.jwtSecret, tokenTTL)
	if err != nil {
		return "", err
	}
	cookie := &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   s.secureCookies,
		SameSite: http.SameSiteLaxMode,
	}
	if persistent {
		cookie.Expires = expires
		cookie.MaxAge = int(tokenTTL.Seconds())
	}
	http.SetCookie(w, cookie)
	return token, nil
}

func (s *Server) clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: s.secureCookies, SameSite: http.SameSiteLaxMode,
	})
}

// requestToken: the session cookie (browser) or "Authorization: Bearer" (scripts, other clients).
func requestToken(r *http.Request) string {
	if c, err := r.Cookie(sessionCookie); err == nil && c.Value != "" {
		return c.Value
	}
	if token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
		return token
	}
	return ""
}

// handleLogout: POST /auth/logout ends this session (this device only).
func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if _, err := s.db.Exec(r.Context(), "UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", claims.ID); err != nil {
		s.logger.Error("logout", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	s.clearSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
}

// handleLogoutOthers: POST /auth/logout-others ends every other session of the user (other devices).
func (s *Server) handleLogoutOthers(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	n, err := s.revokeOtherSessions(r.Context(), claims.Subject, claims.ID)
	if err != nil {
		s.logger.Error("logout others", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"ended": n})
}

func (s *Server) revokeOtherSessions(ctx context.Context, userID, keepID string) (int64, error) {
	tag, err := s.db.Exec(ctx, `
		UPDATE sessions SET revoked_at = now()
		WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL AND expires_at > now()`, userID, keepID)
	return tag.RowsAffected(), err
}

// clientIP is the address of whoever made the request. When it comes through our own frontend
// (Next rewrites /api/*, running on this machine), the client is the last X-Forwarded-For entry.
// Next only fills that header when it is missing, so it is trustworthy only if the edge proxy in front
// of Next (Caddy/nginx/CDN) overwrites it with the real address; otherwise clients can forge it and
// dodge the per-IP limits (the per-email login limit still holds). See TODO (deploy).
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		if fwd := r.Header.Get("X-Forwarded-For"); fwd != "" {
			parts := strings.Split(fwd, ",")
			if last := strings.TrimSpace(parts[len(parts)-1]); net.ParseIP(last) != nil {
				return last
			}
		}
	}
	return host
}

func truncate(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	return string([]rune(s)[:max])
}
