package httpapi

import (
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"bizly-api/internal/database"
)

// Reminders by WhatsApp, sent by hand from the panel (no WhatsApp API): the list of a day's active
// appointments, each with the client's link to cancel or move it; the panel marks the ones sent.

type reminderItem struct {
	appointmentResponse
	ManageToken string `json:"manageToken"`
}

// handleListReminders: GET /reminders?date=YYYY-MM-DD (default: tomorrow where the business is).
// Professionals get their own appointments; owners and admins everyone's.
func (s *Server) handleListReminders(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	ctx := r.Context()
	var prefs companyPrefs
	var day time.Time
	var rows []appointmentRow
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var err error
		if prefs, err = loadCompanyPrefs(ctx, tx, claims.CompanyID); err != nil {
			return err
		}
		if d := r.URL.Query().Get("date"); d != "" {
			if day, err = time.ParseInLocation(dateLayout, d, prefs.loc); err != nil {
				return newHTTPError(http.StatusBadRequest, errAppointmentInvalidRange)
			}
		} else {
			now := time.Now().In(prefs.loc)
			day = time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, prefs.loc)
		}
		staff := ""
		if !isManager(claims.Role) {
			staff = claims.Subject
		}
		res, err := tx.Query(ctx, appointmentSelect+`
			WHERE a.starts_at >= $1 AND a.starts_at < $2 AND a.status IN ('SCHEDULED', 'CONFIRMED')
			  AND ($3 = '' OR a.staff_user_id::text = $3)
			ORDER BY a.starts_at, a.id`, day, day.AddDate(0, 0, 1), staff)
		if err != nil {
			return err
		}
		rows, err = pgx.CollectRows(res, pgx.RowToStructByName[appointmentRow])
		return err
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("reminders", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	items := make([]reminderItem, 0, len(rows))
	for _, row := range rows {
		items = append(items, reminderItem{row.response(prefs.loc), s.manageToken(claims.CompanyID, row.ID)})
	}
	writeJSON(w, http.StatusOK, map[string]any{"date": day.Format(dateLayout), "items": items})
}

// handleReminderSent: POST /appointments/{id}/reminder → 204. Professionals only on their own.
func (s *Server) handleReminderSent(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	ctx := r.Context()
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		staff := ""
		if !isManager(claims.Role) {
			staff = claims.Subject
		}
		tag, err := tx.Exec(ctx, `UPDATE appointments SET reminder_sent_at = now()
			WHERE id = $1 AND ($2 = '' OR staff_user_id::text = $2)`, r.PathValue("id"), staff)
		if err == nil && tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return err
	})
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errAppointmentNotFound)
		return
	}
	if err != nil {
		s.logger.Error("reminder sent", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
