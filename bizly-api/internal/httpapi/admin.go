package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"bizly-api/internal/auth"

	"github.com/jackc/pgx/v5"
)

// Platform admin (/api/v1/admin): subscriptions dashboard and plan changes. Layers, all required:
//  1. a normal, valid login session (requireAuth: session row, not revoked);
//  2. the account's current email (read from the database, not the token) is in ADMIN_EMAILS, which
//     only exists in the server environment, so no app or database bug can make someone an admin;
//  3. a 6-digit 2FA code (TOTP, ADMIN_TOTP_SECRET) opens a 30-minute admin cookie bound to that session:
//     logging out or changing the password ends it too; codes are rate limited and single use;
//  4. requests from other sites are refused (Sec-Fetch-Site) and changes need the X-Bizly-Admin header;
//  5. every change and every 2FA attempt goes to admin_audit.
// Anyone failing 1–2 gets 404, as if the area did not exist. Admin reads only companies, owners and
// subscriptions: the businesses' clients and appointments stay behind RLS.

const (
	adminCookie    = "bizly_admin"
	adminCookieTTL = 30 * time.Minute
	adminPath      = "/api/v1/admin"
)

type adminGate struct {
	emails    map[string]bool
	totpKey   []byte
	cookieKey []byte
	triesUser *rateLimiter
	triesIP   *rateLimiter
}

// EnableAdmin turns the admin area on (see config.AdminEmails). Without it every admin route is a 404.
func (s *Server) EnableAdmin(emails []string, totpKey []byte) {
	if len(emails) == 0 || len(totpKey) == 0 {
		return
	}
	m := make(map[string]bool, len(emails))
	for _, e := range emails {
		m[strings.ToLower(strings.TrimSpace(e))] = true
	}
	mac := hmac.New(sha256.New, []byte(s.jwtSecret))
	mac.Write([]byte("bizly admin cookie v1"))
	s.admin = &adminGate{
		emails:    m,
		totpKey:   totpKey,
		cookieKey: mac.Sum(nil),
		triesUser: newRateLimiter(5, 15*time.Minute),
		triesIP:   newRateLimiter(20, 15*time.Minute),
	}
}

func (g *adminGate) sign(sessionID, email string, exp int64) string {
	mac := hmac.New(sha256.New, g.cookieKey)
	mac.Write([]byte(sessionID + "\n" + email + "\n" + strconv.FormatInt(exp, 10)))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// cookie value: <exp>.<signature over session id + email + exp>
func (g *adminGate) cookieValid(r *http.Request, sessionID, email string, now time.Time) bool {
	c, err := r.Cookie(adminCookie)
	if err != nil {
		return false
	}
	expStr, sig, ok := strings.Cut(c.Value, ".")
	if !ok {
		return false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || now.Unix() > exp {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(sig), []byte(g.sign(sessionID, email, exp))) == 1
}

// adminEmail: the caller's current email if it is an admin's, read from the database each time.
func (s *Server) adminEmail(r *http.Request) (string, bool) {
	claims := claimsFrom(r)
	if s.admin == nil || claims == nil {
		return "", false
	}
	var email string
	if err := s.db.QueryRow(r.Context(), "SELECT lower(email) FROM users WHERE id = $1", claims.Subject).Scan(&email); err != nil {
		return "", false
	}
	return email, s.admin.emails[email]
}

// requireAdmin: requireAuth + admin email + same-site checks; stepUp also needs the 2FA cookie.
func (s *Server) requireAdmin(stepUp bool, next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	inner := s.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		email, ok := s.adminEmail(r)
		if !ok {
			writeError(w, http.StatusNotFound, errNotFound)
			return
		}
		// browsers say where a request comes from; anything but this same site is refused
		if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
			writeError(w, http.StatusNotFound, errNotFound)
			return
		}
		// a custom header can't be sent by a plain cross-site form or link
		if r.Method != http.MethodGet && r.Header.Get("X-Bizly-Admin") != "1" {
			writeError(w, http.StatusForbidden, errAdminHeader)
			return
		}
		if stepUp && !s.admin.cookieValid(r, claimsFrom(r).ID, email, time.Now()) {
			writeError(w, http.StatusUnauthorized, errAdminStepUp)
			return
		}
		next(w, r, email)
	})
	// without any credentials (or with the area off) these routes don't exist: 404, not 401
	return func(w http.ResponseWriter, r *http.Request) {
		if s.admin == nil || requestToken(r) == "" {
			w.Header().Set("Cache-Control", "no-store")
			writeError(w, http.StatusNotFound, errNotFound)
			return
		}
		inner(w, r)
	}
}

func (s *Server) audit(ctx context.Context, email, action string, companyID *string, details map[string]any, ip string) {
	raw, _ := json.Marshal(details)
	if _, err := s.db.Exec(ctx, `INSERT INTO admin_audit (admin_email, action, company_id, details, ip) VALUES ($1, $2, $3, $4, $5)`,
		email, action, companyID, raw, ip); err != nil {
		s.logger.Error("admin audit", "err", err, "action", action)
	}
}

// handleAdminVerify: POST /admin/verify {"code"} opens the admin cookie for 30 minutes.
func (s *Server) handleAdminVerify(w http.ResponseWriter, r *http.Request, email string) {
	ip := s.clientIP(r)
	if !s.admin.triesUser.allow(email) || !s.admin.triesIP.allow(ip) {
		w.Header().Set("Retry-After", "900")
		writeError(w, http.StatusTooManyRequests, errTooManyAttempts)
		return
	}
	var req struct {
		Code string `json:"code"`
	}
	if err := decodeJSON(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}

	step, ok := auth.VerifyTOTP(s.admin.totpKey, req.Code, time.Now())
	if ok {
		// a code works once, even across restarts: the row only moves forward to a newer step
		tag, err := s.db.Exec(r.Context(), `
			INSERT INTO admin_totp_used (admin_email, step) VALUES ($1, $2)
			ON CONFLICT (admin_email) DO UPDATE SET step = EXCLUDED.step, used_at = now()
			WHERE admin_totp_used.step < EXCLUDED.step`, email, step)
		if err != nil {
			s.logger.Error("admin 2fa replay check", "err", err)
			writeError(w, http.StatusInternalServerError, errInternal)
			return
		}
		ok = tag.RowsAffected() == 1
	}
	if !ok {
		s.audit(r.Context(), email, "2fa_failed", nil, nil, ip)
		writeError(w, http.StatusUnauthorized, errAdminBadCode)
		return
	}

	exp := time.Now().Add(adminCookieTTL).Unix()
	http.SetCookie(w, &http.Cookie{
		Name: adminCookie, Value: strconv.FormatInt(exp, 10) + "." + s.admin.sign(claimsFrom(r).ID, email, exp),
		Path: adminPath, MaxAge: int(adminCookieTTL.Seconds()),
		HttpOnly: true, Secure: s.secureCookies, SameSite: http.SameSiteStrictMode,
	})
	s.audit(r.Context(), email, "2fa_ok", nil, nil, ip)
	w.WriteHeader(http.StatusNoContent)
}

// handleAdminLogout: POST /admin/logout closes only the admin cookie (the normal login stays).
func (s *Server) handleAdminLogout(w http.ResponseWriter, r *http.Request, _ string) {
	http.SetCookie(w, &http.Cookie{Name: adminCookie, Value: "", Path: adminPath, MaxAge: -1,
		HttpOnly: true, Secure: s.secureCookies, SameSite: http.SameSiteStrictMode})
	w.WriteHeader(http.StatusNoContent)
}

// handleAdminOverview: GET /admin/overview, numbers for the subscriptions dashboard.
func (s *Server) handleAdminOverview(w http.ResponseWriter, r *http.Request, _ string) {
	ctx := r.Context()
	out := map[string]any{}
	var companies, new30, trialsEnding, trialsExpired int
	var mrrCents int64
	err := s.db.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM companies),
		       (SELECT count(*) FROM companies WHERE created_at > now() - interval '30 days'),
		       (SELECT count(*) FROM subscriptions WHERE status = 'TRIALING' AND trial_ends_at BETWEEN now() AND now() + interval '7 days'),
		       (SELECT count(*) FROM subscriptions WHERE status = 'TRIALING' AND trial_ends_at < now()),
		       (SELECT COALESCE(sum(pp.base_cents), 0) FROM subscriptions s
		          JOIN plan_prices pp ON pp.plan_id = s.plan_id AND pp.currency = 'BRL' WHERE s.status = 'ACTIVE')`,
	).Scan(&companies, &new30, &trialsEnding, &trialsExpired, &mrrCents)
	if err != nil {
		s.logger.Error("admin overview", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	byStatus, err := s.countBy(ctx, "SELECT status::text, count(*) FROM subscriptions GROUP BY 1")
	if err == nil {
		out["byStatus"] = byStatus
		out["activeByPlan"], err = s.countBy(ctx, "SELECT plan_id, count(*) FROM subscriptions WHERE status = 'ACTIVE' GROUP BY 1")
	}
	if err != nil {
		s.logger.Error("admin overview counts", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	out["companies"], out["newLast30Days"] = companies, new30
	out["trialsEndingIn7Days"], out["trialsExpired"] = trialsEnding, trialsExpired
	out["mrr"] = centsToAmount(mrrCents)
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) countBy(ctx context.Context, query string) (map[string]int, error) {
	rows, err := s.db.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	m := map[string]int{}
	defer rows.Close()
	for rows.Next() {
		var k string
		var n int
		if err := rows.Scan(&k, &n); err != nil {
			return nil, err
		}
		m[k] = n
	}
	return m, rows.Err()
}

type adminCompany struct {
	ID               string     `json:"id"`
	Name             string     `json:"name"`
	CreatedAt        time.Time  `json:"createdAt"`
	OwnerName        *string    `json:"ownerName"`
	OwnerEmail       *string    `json:"ownerEmail"`
	StaffCount       int        `json:"staffCount"`
	PlanID           *string    `json:"planId"`
	Status           *string    `json:"status"`
	TrialEndsAt      *time.Time `json:"trialEndsAt"`
	CurrentPeriodEnd *time.Time `json:"currentPeriodEnd"`
}

// handleAdminCompanies: GET /admin/companies?q=&page=&limit= (company name or owner email).
func (s *Server) handleAdminCompanies(w http.ResponseWriter, r *http.Request, _ string) {
	ctx := r.Context()
	page, limit := parsePagination(r)
	pattern := searchPattern(r)
	const where = `WHERE c.name ILIKE $1 OR EXISTS (
		SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
		WHERE m.company_id = c.id AND m.role = 'OWNER' AND u.email ILIKE $1)`
	var total int
	if err := s.db.QueryRow(ctx, "SELECT count(*) FROM companies c "+where, pattern).Scan(&total); err != nil {
		s.logger.Error("admin companies count", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	rows, err := s.db.Query(ctx, `
		SELECT c.id, c.name, c.created_at, o.name, o.email,
		       (SELECT count(*) FROM memberships m WHERE m.company_id = c.id AND m.removed_at IS NULL),
		       s.plan_id, s.status::text, s.trial_ends_at, s.current_period_end
		FROM companies c
		LEFT JOIN subscriptions s ON s.company_id = c.id
		LEFT JOIN LATERAL (
			SELECT u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id
			WHERE m.company_id = c.id AND m.role = 'OWNER' ORDER BY m.created_at LIMIT 1
		) o ON true
		`+where+`
		ORDER BY c.created_at DESC, c.id DESC
		LIMIT $2 OFFSET $3`, pattern, limit, (page-1)*limit)
	if err != nil {
		s.logger.Error("admin companies", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (adminCompany, error) {
		var c adminCompany
		err := row.Scan(&c.ID, &c.Name, &c.CreatedAt, &c.OwnerName, &c.OwnerEmail, &c.StaffCount,
			&c.PlanID, &c.Status, &c.TrialEndsAt, &c.CurrentPeriodEnd)
		return c, err
	})
	if err != nil {
		s.logger.Error("admin companies scan", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse[adminCompany]{Items: items, Total: total, Page: page, Limit: limit})
}

type adminSubscriptionInput struct {
	PlanID           string  `json:"planId"`
	Status           string  `json:"status"`
	TrialEndsAt      *string `json:"trialEndsAt"`      // YYYY-MM-DD (end of that day, UTC) or null
	CurrentPeriodEnd *string `json:"currentPeriodEnd"` // same
	Reason           string  `json:"reason"`
}

func parseAdminDate(s *string) (*time.Time, error) {
	if s == nil || *s == "" {
		return nil, nil
	}
	d, err := time.Parse(dateLayout, *s)
	if err != nil {
		return nil, err
	}
	end := d.Add(24*time.Hour - time.Second)
	if end.Before(time.Now().AddDate(-1, 0, 0)) || end.After(time.Now().AddDate(5, 0, 0)) {
		return nil, errors.New("out of range")
	}
	return &end, nil
}

// handleAdminUpdateSubscription: PATCH /admin/companies/{id}/subscription. Before/after and the reason
// go to admin_audit in the same transaction: no change without its record.
func (s *Server) handleAdminUpdateSubscription(w http.ResponseWriter, r *http.Request, email string) {
	companyID := r.PathValue("id")
	var in adminSubscriptionInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.Reason = strings.TrimSpace(in.Reason)
	switch in.Status {
	case "TRIALING", "ACTIVE", "PAST_DUE", "CANCELED":
	default:
		writeError(w, http.StatusBadRequest, errAdminInvalid)
		return
	}
	if n := utf8.RuneCountInString(in.Reason); n < 3 || n > 500 {
		writeError(w, http.StatusBadRequest, errAdminReason)
		return
	}
	trialEnd, err1 := parseAdminDate(in.TrialEndsAt)
	periodEnd, err2 := parseAdminDate(in.CurrentPeriodEnd)
	if err1 != nil || err2 != nil || (in.Status == "TRIALING" && trialEnd == nil) {
		writeError(w, http.StatusBadRequest, errAdminInvalid)
		return
	}

	ctx := r.Context()
	ip := s.clientIP(r)
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM plans WHERE id = $1 AND is_active)", in.PlanID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return newHTTPError(http.StatusBadRequest, errAdminInvalid)
		}
		before := map[string]any{}
		var plan, status string
		var tEnd, pEnd *time.Time
		err := tx.QueryRow(ctx, `SELECT plan_id, status::text, trial_ends_at, current_period_end FROM subscriptions
			WHERE company_id = $1 FOR UPDATE`, companyID).Scan(&plan, &status, &tEnd, &pEnd)
		if errors.Is(err, pgx.ErrNoRows) || isNotFound(err) {
			return newHTTPError(http.StatusNotFound, errNotFound)
		}
		if err != nil {
			return err
		}
		before["planId"], before["status"], before["trialEndsAt"], before["currentPeriodEnd"] = plan, status, tEnd, pEnd
		if _, err := tx.Exec(ctx, `UPDATE subscriptions SET plan_id = $2, status = $3, trial_ends_at = $4,
			current_period_end = $5, updated_at = now() WHERE company_id = $1`,
			companyID, in.PlanID, in.Status, trialEnd, periodEnd); err != nil {
			return err
		}
		after := map[string]any{"planId": in.PlanID, "status": in.Status, "trialEndsAt": trialEnd, "currentPeriodEnd": periodEnd}
		raw, _ := json.Marshal(map[string]any{"before": before, "after": after, "reason": in.Reason})
		_, err = tx.Exec(ctx, `INSERT INTO admin_audit (admin_email, action, company_id, details, ip)
			VALUES ($1, 'subscription_update', $2, $3, $4)`, email, companyID, raw, ip)
		return err
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("admin update subscription", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type adminAuditEntry struct {
	AdminEmail  string          `json:"adminEmail"`
	Action      string          `json:"action"`
	CompanyID   *string         `json:"companyId"`
	CompanyName *string         `json:"companyName"`
	Details     json.RawMessage `json:"details"`
	IP          *string         `json:"ip"`
	CreatedAt   time.Time       `json:"createdAt"`
}

// handleAdminAudit: GET /admin/audit?page=&limit=, newest first.
func (s *Server) handleAdminAudit(w http.ResponseWriter, r *http.Request, _ string) {
	ctx := r.Context()
	page, limit := parsePagination(r)
	var total int
	if err := s.db.QueryRow(ctx, "SELECT count(*) FROM admin_audit").Scan(&total); err != nil {
		s.logger.Error("admin audit count", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	rows, err := s.db.Query(ctx, `
		SELECT a.admin_email, a.action, a.company_id, c.name, a.details, a.ip, a.created_at
		FROM admin_audit a LEFT JOIN companies c ON c.id = a.company_id
		ORDER BY a.created_at DESC LIMIT $1 OFFSET $2`, limit, (page-1)*limit)
	if err != nil {
		s.logger.Error("admin audit", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (adminAuditEntry, error) {
		var e adminAuditEntry
		err := row.Scan(&e.AdminEmail, &e.Action, &e.CompanyID, &e.CompanyName, &e.Details, &e.IP, &e.CreatedAt)
		return e, err
	})
	if err != nil {
		s.logger.Error("admin audit scan", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, pageResponse[adminAuditEntry]{Items: items, Total: total, Page: page, Limit: limit})
}
