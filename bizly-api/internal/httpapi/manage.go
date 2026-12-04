package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"bizly-api/internal/database"
)

// The client's own link to an appointment (/a/{token}): see it, cancel it, or move it through the
// booking page. The token is signed, not stored: company id + appointment id + HMAC. It works until
// the appointment starts; changing JWT_SECRET invalidates every link.

func (s *Server) manageKey() []byte {
	mac := hmac.New(sha256.New, []byte(s.jwtSecret))
	mac.Write([]byte("bizly appointment link v1"))
	return mac.Sum(nil)
}

// uuidBytes: "xxxxxxxx-xxxx-..." → 16 bytes.
func uuidBytes(id string) ([]byte, bool) {
	b, err := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return b, err == nil && len(b) == 16
}

func uuidString(b []byte) string {
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func (s *Server) manageToken(companyID, appointmentID string) string {
	c, ok1 := uuidBytes(companyID)
	a, ok2 := uuidBytes(appointmentID)
	if !ok1 || !ok2 {
		return ""
	}
	payload := append(c, a...)
	mac := hmac.New(sha256.New, s.manageKey())
	mac.Write(payload)
	return base64.RawURLEncoding.EncodeToString(append(payload, mac.Sum(nil)[:16]...))
}

// parseManageToken returns the company and appointment ids of a valid token.
func (s *Server) parseManageToken(token string) (companyID, appointmentID string, ok bool) {
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(raw) != 48 {
		return "", "", false
	}
	mac := hmac.New(sha256.New, s.manageKey())
	mac.Write(raw[:32])
	if !hmac.Equal(raw[32:], mac.Sum(nil)[:16]) {
		return "", "", false
	}
	return uuidString(raw[:16]), uuidString(raw[16:32]), true
}

type managedAppointment struct {
	Company   string  `json:"company"`
	Slug      string  `json:"slug"`
	Phone     *string `json:"phone"`
	Address   *string `json:"address"`
	ServiceID string  `json:"serviceId"`
	Service   string  `json:"service"`
	StaffID   *string `json:"staffId"`
	Staff     *string `json:"staff"`
	Client    string  `json:"client"`
	Date      string  `json:"date"`
	Time      string  `json:"time"`
	EndTime   string  `json:"endTime"`
	Price     float64 `json:"price"`
	Currency  string  `json:"currency"`
	Status    string  `json:"status"`
	// can still be cancelled or moved: active and not started yet
	Changeable bool `json:"changeable"`
	// the booking page is on, so "reschedule" can pick a new time there
	CanReschedule bool `json:"canReschedule"`
}

// managed is an appointment loaded for its link, with the company's zone.
type managed struct {
	row     appointmentRow
	loc     *time.Location
	company managedAppointment
}

func (m managed) changeable(now time.Time) bool {
	return (m.row.Status == "SCHEDULED" || m.row.Status == "CONFIRMED") && now.Before(m.row.StartsAt)
}

// loadManaged reads the appointment behind a link inside the company's tenant transaction.
// forUpdate locks the row (cancel and reschedule).
func loadManaged(ctx context.Context, tx pgx.Tx, companyID, appointmentID string, forUpdate bool) (managed, error) {
	var m managed
	var tz string
	err := tx.QueryRow(ctx, "SELECT name, slug, phone, address, currency, timezone FROM companies WHERE id = $1", companyID).
		Scan(&m.company.Company, &m.company.Slug, &m.company.Phone, &m.company.Address, &m.company.Currency, &tz)
	if err != nil {
		return m, err
	}
	if m.loc, err = time.LoadLocation(tz); err != nil {
		m.loc = time.UTC
	}
	q := appointmentSelect + " WHERE a.id = $1"
	if forUpdate {
		q += " FOR UPDATE OF a"
	}
	rows, err := tx.Query(ctx, q, appointmentID)
	if err != nil {
		return m, err
	}
	m.row, err = pgx.CollectOneRow(rows, pgx.RowToStructByName[appointmentRow])
	return m, err
}

// managedRequest checks the rate limit and the token; the caller answers nothing more when ok is false.
func (s *Server) managedRequest(w http.ResponseWriter, r *http.Request, limiter *rateLimiter) (companyID, appointmentID string, ok bool) {
	if !limiter.allow(s.clientIP(r)) {
		w.Header().Set("Retry-After", "60")
		writeError(w, http.StatusTooManyRequests, errBookingTooManyRequests)
		return "", "", false
	}
	companyID, appointmentID, ok = s.parseManageToken(r.PathValue("token"))
	if !ok {
		writeError(w, http.StatusNotFound, errManageNotFound)
	}
	return companyID, appointmentID, ok
}

// handleGetManaged: GET /public/appointments/{token}.
func (s *Server) handleGetManaged(w http.ResponseWriter, r *http.Request) {
	companyID, appointmentID, ok := s.managedRequest(w, r, s.publicReads)
	if !ok {
		return
	}
	ctx := r.Context()
	var m managed
	err := database.WithTenant(ctx, s.db, companyID, func(tx pgx.Tx) error {
		var err error
		m, err = loadManaged(ctx, tx, companyID, appointmentID, false)
		return err
	})
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errManageNotFound)
		return
	}
	if err != nil {
		s.logger.Error("manage: load", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	out := m.company
	start, end := m.row.StartsAt.In(m.loc), m.row.EndsAt.In(m.loc)
	out.ServiceID, out.Service, out.StaffID, out.Staff = m.row.ServiceID, m.row.ServiceName, m.row.StaffID, m.row.StaffName
	out.Client, out.Status = m.row.ClientName, m.row.Status
	out.Date, out.Time, out.EndTime = start.Format(dateLayout), start.Format(timeLayout), end.Format(timeLayout)
	out.Price = centsToAmount(m.row.PriceCents)
	out.Changeable = m.changeable(time.Now())
	if out.Changeable {
		_, open, err := s.loadPublicCompany(ctx, out.Slug)
		out.CanReschedule = err == nil && open
	}
	writeJSON(w, http.StatusOK, out)
}

// handleCancelManaged: POST /public/appointments/{token}/cancel → 204; the team is told (bell and push).
func (s *Server) handleCancelManaged(w http.ResponseWriter, r *http.Request) {
	companyID, appointmentID, ok := s.managedRequest(w, r, s.publicBookings)
	if !ok {
		return
	}
	ctx := r.Context()
	var event bookingEvent
	err := database.WithTenant(ctx, s.db, companyID, func(tx pgx.Tx) error {
		m, err := cancelManaged(ctx, tx, companyID, appointmentID)
		if err != nil {
			return err
		}
		event = m.event(eventCancel, companyID)
		return addBookingNotifications(ctx, tx, event)
	})
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errManageNotFound)
		return
	}
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("manage: cancel", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	s.notifyBookingEvent(event)
	w.WriteHeader(http.StatusNoContent)
}

// cancelManaged cancels the appointment behind a link if it can still change (409 otherwise).
func cancelManaged(ctx context.Context, tx pgx.Tx, companyID, appointmentID string) (managed, error) {
	m, err := loadManaged(ctx, tx, companyID, appointmentID, true)
	if err != nil {
		return m, err
	}
	if !m.changeable(time.Now()) {
		return m, newHTTPError(http.StatusConflict, errManageClosed)
	}
	_, err = tx.Exec(ctx, "UPDATE appointments SET status = 'CANCELLED' WHERE id = $1", appointmentID)
	return m, err
}

func (m managed) event(kind, companyID string) bookingEvent {
	e := bookingEvent{kind: kind, companyID: companyID, client: m.row.ClientName, service: m.row.ServiceName,
		start: m.row.StartsAt.In(m.loc)}
	if m.row.StaffID != nil {
		e.staffID = *m.row.StaffID
	}
	if m.row.StaffName != nil {
		e.staff = *m.row.StaffName
	}
	return e
}

// rescheduleFrom cancels the appointment being moved, inside the new booking's transaction, before
// the free times are computed (so its own slot counts as free). The new one keeps its client.
func (s *Server) rescheduleFrom(ctx context.Context, tx pgx.Tx, token, companyID string) (managed, error) {
	cid, aid, ok := s.parseManageToken(token)
	if !ok || cid != companyID { // another business's link on this page: same answer as a bad link
		return managed{}, newHTTPError(http.StatusNotFound, errManageNotFound)
	}
	m, err := cancelManaged(ctx, tx, cid, aid)
	if isNotFound(err) {
		return m, newHTTPError(http.StatusNotFound, errManageNotFound)
	}
	return m, err
}
