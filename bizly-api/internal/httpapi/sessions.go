package httpapi

import (
	"context"
	"crypto/subtle"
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
		INSERT INTO sessions (user_id, expires_at, user_agent, ip, persistent) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
		user.ID, expires, truncate(r.UserAgent(), 200), s.clientIP(r), persistent).Scan(&sessionID)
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
	s.setSessionCookie(w, token, expires, persistent)
	return token, nil
}

func (s *Server) setSessionCookie(w http.ResponseWriter, token string, expires time.Time, persistent bool) {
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
		cookie.MaxAge = int(time.Until(expires).Seconds())
	}
	http.SetCookie(w, cookie)
}

// sessionRenewAfter: a browser session in use gets 7 more days at most once a day, so whoever uses Bizly
// keeps logged in, and only 7 days without opening it log the person out.
const sessionRenewAfter = 24 * time.Hour

// renewSession pushes the session's end to now + tokenTTL and sends a new token for the same session
// (same id, so logout and "log out other devices" keep working). Best effort: failures only log.
func (s *Server) renewSession(ctx context.Context, w http.ResponseWriter, claims *auth.Claims) {
	expires := time.Now().Add(tokenTTL)
	var persistent bool
	err := s.db.QueryRow(ctx, `
		UPDATE sessions SET expires_at = $2 WHERE id = $1 AND revoked_at IS NULL AND expires_at > now()
		RETURNING persistent`, claims.ID, expires).Scan(&persistent)
	if err != nil {
		s.logger.Error("sessions: renew", "err", err)
		return
	}
	token, err := auth.IssueToken(claims.ID, claims.Subject, claims.Email, claims.Role, claims.CompanyID, s.jwtSecret, tokenTTL)
	if err != nil {
		s.logger.Error("sessions: renew token", "err", err)
		return
	}
	s.setSessionCookie(w, token, expires, persistent)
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

func (s *Server) clientIP(r *http.Request) string {
	return clientIP(r, s.proxySecret)
}

// clientIP is the address of whoever made the request, used for the per-IP limits and session records.
//   - Through our frontend on this machine (Next rewrites /api/*, VPS kit): the last X-Forwarded-For
//     entry. Next only fills that header when it is missing, so the edge proxy in front of Next
//     (Caddy) must overwrite it with the real address.
//   - Through Vercel (free-tier kit): Vercel sets X-Origin-Secret and overwrites X-Forwarded-For with
//     the visitor's address; the host's own proxy (Render) may append after it, so take the first entry.
//   - Anything else: the TCP peer. Forged headers from outside are ignored.
func clientIP(r *http.Request, proxySecret string) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	fwd := strings.Split(r.Header.Get("X-Forwarded-For"), ",")

	if proxySecret != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Origin-Secret")), []byte(proxySecret)) == 1 {
		if first := strings.TrimSpace(fwd[0]); net.ParseIP(first) != nil {
			return first
		}
		return host
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		if last := strings.TrimSpace(fwd[len(fwd)-1]); net.ParseIP(last) != nil {
			return last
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
