// Package httpapi wires the HTTP routes.
package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Server struct {
	db        *pgxpool.Pool
	logger    *slog.Logger
	jwtSecret string
	exports   *exportGate // limits PDFs built at the same time (see exportlimits.go)
	// session cookie only over HTTPS (production); local development runs on plain HTTP
	secureCookies bool
	// shared with the edge proxy in front of the frontend (Vercel); see clientIP
	proxySecret string
	// public booking page, per client IP (see booking.go)
	publicReads    *rateLimiter
	publicBookings *rateLimiter
	// password guessing and sign-up abuse, per client IP and per account email (see auth.go)
	loginByIP    *rateLimiter
	loginByEmail *rateLimiter
	signupByIP   *rateLimiter
	// platform admin; nil = admin area off (see admin.go)
	admin *adminGate
	// web push; nil = notifications off (see push.go)
	push *pushConfig
}

func NewServer(db *pgxpool.Pool, logger *slog.Logger, jwtSecret string, secureCookies bool, proxySecret string) *Server {
	return &Server{
		db: db, logger: logger, jwtSecret: jwtSecret, secureCookies: secureCookies, proxySecret: proxySecret,
		exports:        newExportGate(2, 15*time.Second),
		publicReads:    newRateLimiter(120, time.Minute),
		publicBookings: newRateLimiter(5, 10*time.Minute),
		loginByIP:      newRateLimiter(30, 15*time.Minute),
		loginByEmail:   newRateLimiter(10, 15*time.Minute),
		signupByIP:     newRateLimiter(10, time.Hour),
	}
}

// DisableRateLimits turns off the public, login and sign-up limits (local end-to-end tests only;
// config refuses it in production). The admin 2FA limits stay on.
func (s *Server) DisableRateLimits() {
	for _, l := range []*rateLimiter{s.publicReads, s.publicBookings, s.loginByIP, s.loginByEmail, s.signupByIP} {
		l.off = true
	}
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", s.handleHealth)
	mux.HandleFunc("GET /livez", handleLivez)
	mux.HandleFunc("POST /api/v1/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/v1/auth/register", s.handleRegister)
	mux.HandleFunc("GET /api/v1/auth/me", s.requireAuth(s.handleMe))
	mux.HandleFunc("POST /api/v1/auth/logout", s.requireAuth(s.handleLogout))
	mux.HandleFunc("POST /api/v1/auth/logout-others", s.requireAuth(s.handleLogoutOthers))

	// platform admin: 404 for everyone else; data routes need the 2FA cookie (admin.go)
	mux.HandleFunc("POST /api/v1/admin/verify", s.requireAdmin(false, s.handleAdminVerify))
	mux.HandleFunc("POST /api/v1/admin/logout", s.requireAdmin(false, s.handleAdminLogout))
	mux.HandleFunc("GET /api/v1/admin/overview", s.requireAdmin(true, s.handleAdminOverview))
	mux.HandleFunc("GET /api/v1/admin/companies", s.requireAdmin(true, s.handleAdminCompanies))
	mux.HandleFunc("PATCH /api/v1/admin/companies/{id}/subscription", s.requireAdmin(true, s.handleAdminUpdateSubscription))
	mux.HandleFunc("GET /api/v1/admin/audit", s.requireAdmin(true, s.handleAdminAudit))
	mux.HandleFunc("GET /api/v1/admin/feedback", s.requireAdmin(true, s.handleAdminFeedback))
	mux.HandleFunc("POST /api/v1/admin/password-reset", s.requireAdmin(true, s.handleAdminPasswordReset))

	// one-time password link made by the platform admin (passwordreset.go)
	mux.HandleFunc("GET /api/v1/password-reset/{token}", s.handleGetPasswordReset)
	mux.HandleFunc("POST /api/v1/password-reset/{token}", s.handlePasswordReset)
	// own preferences stay editable even with an inactive subscription
	mux.HandleFunc("PATCH /api/v1/auth/me", s.requireAuth(s.handleUpdateMe))
	mux.HandleFunc("GET /api/v1/plans", s.handleListPlans)
	mux.HandleFunc("GET /api/v1/subscription", s.requireAuth(s.handleGetSubscription))
	mux.HandleFunc("GET /api/v1/clients", s.requireAuth(s.handleListClients))
	// beta feedback: anyone signed in, also on a read-only account
	mux.HandleFunc("POST /api/v1/feedback", s.requireAuth(s.handlePostFeedback))

	// the bell (notifications.go) and notifications on this device (push.go); also on a read-only account
	mux.HandleFunc("GET /api/v1/notifications", s.requireAuth(s.handleNotifications))
	mux.HandleFunc("POST /api/v1/notifications/read", s.requireAuth(s.handleNotificationsRead))
	mux.HandleFunc("GET /api/v1/push/key", s.requireAuth(s.handlePushKey))
	mux.HandleFunc("POST /api/v1/push/subscriptions", s.requireAuth(s.handlePushSubscribe))
	mux.HandleFunc("DELETE /api/v1/push/subscriptions", s.requireAuth(s.handlePushUnsubscribe))

	// the whole client base: owner/admin only. The schedule can be printed by everyone (prices for managers only).
	mux.HandleFunc("GET /api/v1/clients/export/pdf", s.requireAuth(s.requireClientExport(s.handleExportClientsPDF)))
	mux.HandleFunc("GET /api/v1/appointments/export/pdf", s.requireAuth(s.handleExportAppointmentsPDF))
	// writes need an active subscription; reads keep working when it lapses
	mux.HandleFunc("POST /api/v1/clients", s.requireAuth(s.requireWriteAccess(s.handleCreateClient)))
	mux.HandleFunc("PUT /api/v1/clients/{id}", s.requireAuth(s.requireWriteAccess(s.handleUpdateClient)))
	mux.HandleFunc("DELETE /api/v1/clients/{id}", s.requireAuth(s.requireWriteAccess(s.handleDeleteClient)))

	// everyone in the company reads the catalog; only OWNER/ADMIN change it
	mux.HandleFunc("GET /api/v1/services", s.requireAuth(s.handleListServices))
	mux.HandleFunc("POST /api/v1/services", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleCreateService))))
	mux.HandleFunc("PUT /api/v1/services/{id}", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleUpdateService))))
	mux.HandleFunc("DELETE /api/v1/services/{id}", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleDeleteService))))

	// the whole team uses the schedule
	mux.HandleFunc("GET /api/v1/appointments", s.requireAuth(s.handleListAppointments))
	mux.HandleFunc("POST /api/v1/appointments", s.requireAuth(s.requireWriteAccess(s.handleCreateAppointment)))
	mux.HandleFunc("PUT /api/v1/appointments/{id}", s.requireAuth(s.requireWriteAccess(s.handleUpdateAppointment)))
	mux.HandleFunc("PATCH /api/v1/appointments/{id}/status", s.requireAuth(s.requireWriteAccess(s.handleUpdateAppointmentStatus)))
	mux.HandleFunc("DELETE /api/v1/appointments/{id}", s.requireAuth(s.requireWriteAccess(s.handleDeleteAppointment)))
	mux.HandleFunc("POST /api/v1/appointments/{id}/reminder", s.requireAuth(s.requireWriteAccess(s.handleReminderSent)))
	mux.HandleFunc("GET /api/v1/reminders", s.requireAuth(s.handleListReminders))

	// money: owner and admins only; the dashboard hides the money part from STAFF itself
	mux.HandleFunc("GET /api/v1/dashboard/stats", s.requireAuth(s.handleDashboardStats))
	mux.HandleFunc("GET /api/v1/analytics", s.requireAuth(s.requireManager(s.handleAnalytics)))
	mux.HandleFunc("GET /api/v1/transactions", s.requireAuth(s.requireManager(s.handleListTransactions)))
	mux.HandleFunc("POST /api/v1/transactions", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleCreateTransaction))))
	mux.HandleFunc("PUT /api/v1/transactions/{id}", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleUpdateTransaction))))
	mux.HandleFunc("DELETE /api/v1/transactions/{id}", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleDeleteTransaction))))
	// staff get only their own row ("my earnings"); checked in the handler
	mux.HandleFunc("GET /api/v1/reports/commissions", s.requireAuth(s.handleCommissionReport))
	// owner only (checked in the handler)
	mux.HandleFunc("PUT /api/v1/team/members/{id}/commission", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleSetCommission))))

	mux.HandleFunc("GET /api/v1/members", s.requireAuth(s.handleListMembers))

	// team management: owner and admins only
	mux.HandleFunc("GET /api/v1/team", s.requireAuth(s.requireManager(s.handleGetTeam)))
	mux.HandleFunc("POST /api/v1/team/invitations", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleCreateInvitation))))
	mux.HandleFunc("DELETE /api/v1/team/invitations/{id}", s.requireAuth(s.requireManager(s.handleDeleteInvitation)))
	mux.HandleFunc("GET /api/v1/team/members/{id}/schedule", s.requireAuth(s.requireManager(s.handleGetStaffSchedule)))
	mux.HandleFunc("PUT /api/v1/team/members/{id}/schedule", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handlePutStaffSchedule))))
	mux.HandleFunc("POST /api/v1/team/members/{id}/time-off", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleAddTimeOff))))
	mux.HandleFunc("DELETE /api/v1/team/time-off/{id}", s.requireAuth(s.requireManager(s.handleDeleteTimeOff)))
	mux.HandleFunc("PATCH /api/v1/team/members/{id}", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleUpdateMemberRole))))
	// removing someone must work even with an inactive subscription (it frees a seat)
	mux.HandleFunc("DELETE /api/v1/team/members/{id}", s.requireAuth(s.requireManager(s.handleRemoveMember)))

	// public: whoever has the invitation link
	mux.HandleFunc("GET /api/v1/invitations/{token}", s.handleGetInvitation)
	mux.HandleFunc("POST /api/v1/invitations/{token}/accept", s.handleAcceptInvitation)
	// online booking: settings for owner/admin; the page itself is public (rate limited per IP)
	mux.HandleFunc("GET /api/v1/settings/booking", s.requireAuth(s.requireManager(s.handleGetBookingSettings)))
	mux.HandleFunc("PUT /api/v1/settings/booking", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handlePutBookingSettings))))
	mux.HandleFunc("PUT /api/v1/settings/booking/slug", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handlePutBookingSlug))))
	mux.HandleFunc("PUT /api/v1/settings/booking/overage", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handlePutBookingOverage))))
	mux.HandleFunc("GET /api/v1/public/booking/{slug}", s.handlePublicBookingPage)
	mux.HandleFunc("GET /api/v1/public/booking/{slug}/slots", s.handlePublicSlots)
	mux.HandleFunc("GET /api/v1/public/booking/{slug}/days", s.handlePublicDays)
	mux.HandleFunc("POST /api/v1/public/booking/{slug}/appointments", s.handlePublicBook)
	// the client's own link to an appointment (manage.go)
	mux.HandleFunc("GET /api/v1/public/appointments/{token}", s.handleGetManaged)
	mux.HandleFunc("POST /api/v1/public/appointments/{token}/cancel", s.handleCancelManaged)

	mux.HandleFunc("GET /api/v1/settings/company", s.requireAuth(s.handleGetCompany))
	mux.HandleFunc("PUT /api/v1/settings/company", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handleUpdateCompany))))
	// your own account: always editable, even with an inactive subscription (security: change a leaked password)
	mux.HandleFunc("GET /api/v1/settings/account", s.requireAuth(s.handleGetAccount))
	mux.HandleFunc("PUT /api/v1/settings/account", s.requireAuth(s.handleUpdateAccount))
	mux.HandleFunc("PUT /api/v1/settings/account/password", s.requireAuth(s.handleChangePassword))
	mux.HandleFunc("GET /api/v1/settings/permissions", s.requireAuth(s.handleGetPermissions))
	mux.HandleFunc("PUT /api/v1/settings/permissions", s.requireAuth(s.requireWriteAccess(s.handlePutPermissions)))
	mux.HandleFunc("GET /api/v1/settings/hours", s.requireAuth(s.handleGetHours))
	mux.HandleFunc("PUT /api/v1/settings/hours", s.requireAuth(s.requireManager(s.requireWriteAccess(s.handlePutHours))))
	return s.logRequests(cors(mux))
}

// handleLivez answers without touching the database: for host health checks and keep-alive pings,
// so a sleeping managed database (Neon) is not woken up every few minutes.
func handleLivez(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()

	if err := s.db.Ping(ctx); err != nil {
		s.logger.Error("health: database unavailable", "err", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "error", "database": "down"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "database": "ok"})
}
