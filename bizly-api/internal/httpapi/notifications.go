package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

// The bell in the panel: one row per person to tell (the booked professional, owners and admins).
// notifications has no RLS: always filtered by the token's user and company ids.

const (
	notificationsListed = 30
	notificationsKeep   = "90 days"
)

// bookingNotice is what the bell shows (date and time in the company's zone; old* only on a reschedule).
type bookingNotice struct {
	Client  string `json:"client"`
	Service string `json:"service"`
	Staff   string `json:"staff"`
	Date    string `json:"date"`
	Time    string `json:"time"`
	OldDate string `json:"oldDate,omitempty"`
	OldTime string `json:"oldTime,omitempty"`
}

// addBookingNotifications runs in the change's transaction, so a failed change leaves no notice.
func addBookingNotifications(ctx context.Context, tx pgx.Tx, b bookingEvent) error {
	n := bookingNotice{Client: b.client, Service: b.service, Staff: b.staff,
		Date: b.start.Format(dateLayout), Time: b.start.Format(timeLayout)}
	if b.kind == eventReschedule {
		n.OldDate, n.OldTime = b.oldStart.Format(dateLayout), b.oldStart.Format(timeLayout)
	}
	data, err := json.Marshal(n)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO notifications (company_id, user_id, kind, data)
		SELECT $1, m.user_id, $4, $3 FROM memberships m
		WHERE m.company_id = $1 AND (m.user_id = $2 OR m.role IN ('OWNER', 'ADMIN'))`,
		b.companyID, b.staffID, data, b.kind); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, "DELETE FROM notifications WHERE company_id = $1 AND created_at < now() - interval '"+notificationsKeep+"'",
		b.companyID)
	return err
}

type notificationItem struct {
	ID        string          `json:"id"`
	Kind      string          `json:"kind"`
	Data      json.RawMessage `json:"data"`
	Read      bool            `json:"read"`
	CreatedAt time.Time       `json:"createdAt"`
}

// handleNotifications: GET /notifications → the latest ones and how many are unread.
func (s *Server) handleNotifications(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	ctx := r.Context()
	var unread int
	if err := s.db.QueryRow(ctx, "SELECT count(*) FROM notifications WHERE user_id = $1 AND company_id = $2 AND read_at IS NULL",
		claims.Subject, claims.CompanyID).Scan(&unread); err != nil {
		s.logger.Error("notifications count", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	rows, err := s.db.Query(ctx, `
		SELECT id, kind, data, read_at IS NOT NULL, created_at FROM notifications
		WHERE user_id = $1 AND company_id = $2 ORDER BY created_at DESC LIMIT $3`,
		claims.Subject, claims.CompanyID, notificationsListed)
	if err != nil {
		s.logger.Error("notifications", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (notificationItem, error) {
		var n notificationItem
		err := row.Scan(&n.ID, &n.Kind, &n.Data, &n.Read, &n.CreatedAt)
		return n, err
	})
	if err != nil {
		s.logger.Error("notifications scan", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "unread": unread})
}

// handleNotificationsRead: POST /notifications/read → 204; everything up to now counts as seen.
func (s *Server) handleNotificationsRead(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if _, err := s.db.Exec(r.Context(), "UPDATE notifications SET read_at = now() WHERE user_id = $1 AND company_id = $2 AND read_at IS NULL",
		claims.Subject, claims.CompanyID); err != nil {
		s.logger.Error("notifications read", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
