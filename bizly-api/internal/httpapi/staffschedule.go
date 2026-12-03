package httpapi

import (
	"context"
	"net/http"
	"time"
	"unicode/utf8"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// Per-professional hours (with a break) and days off (migration 00015). Managers edit them on the Team
// page; online booking treats every minute outside them as busy (staffUnavailability), so computeSlots
// itself doesn't change.

type staffDay struct {
	DayOfWeek  int     `json:"dayOfWeek"`
	Start      string  `json:"start"`
	End        string  `json:"end"`
	BreakStart *string `json:"breakStart"`
	BreakEnd   *string `json:"breakEnd"`
}

type staffTimeOff struct {
	ID       string  `json:"id"`
	StartsOn string  `json:"startsOn"`
	EndsOn   string  `json:"endsOn"`
	Note     *string `json:"note"`
}

type staffScheduleResponse struct {
	Custom  bool           `json:"custom"` // false = follows the business hours
	Days    []staffDay     `json:"days"`
	TimeOff []staffTimeOff `json:"timeOff"` // current and future only
}

// checkActiveMember: the professional belongs to the caller's company (memberships has no RLS).
func (s *Server) checkActiveMember(ctx context.Context, companyID, userID string) error {
	var ok bool
	err := s.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM memberships WHERE company_id = $1 AND user_id = $2 AND removed_at IS NULL)`,
		companyID, userID).Scan(&ok)
	if isNotFound(err) || (err == nil && !ok) {
		return newHTTPError(http.StatusNotFound, errTeamMemberNotFound)
	}
	return err
}

// handleGetStaffSchedule: GET /team/members/{id}/schedule.
func (s *Server) handleGetStaffSchedule(w http.ResponseWriter, r *http.Request) {
	claims, ctx, userID := claimsFrom(r), r.Context(), r.PathValue("id")
	if err := s.checkActiveMember(ctx, claims.CompanyID, userID); err != nil {
		s.writeScheduleError(w, err, "get staff schedule")
		return
	}
	out := staffScheduleResponse{Days: []staffDay{}, TimeOff: []staffTimeOff{}}
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT day_of_week, to_char(starts_at, 'HH24:MI'), to_char(ends_at, 'HH24:MI'),
			       to_char(break_start, 'HH24:MI'), to_char(break_end, 'HH24:MI')
			FROM staff_schedules WHERE user_id = $1 ORDER BY day_of_week`, userID)
		if err != nil {
			return err
		}
		out.Days, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (staffDay, error) {
			var d staffDay
			err := row.Scan(&d.DayOfWeek, &d.Start, &d.End, &d.BreakStart, &d.BreakEnd)
			return d, err
		})
		if err != nil {
			return err
		}
		out.Custom = len(out.Days) > 0
		rows, err = tx.Query(ctx, `
			SELECT id, to_char(starts_on, 'YYYY-MM-DD'), to_char(ends_on, 'YYYY-MM-DD'), note FROM staff_time_off
			WHERE user_id = $1 AND ends_on >= current_date - 1 ORDER BY starts_on`, userID)
		if err != nil {
			return err
		}
		out.TimeOff, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (staffTimeOff, error) {
			var t staffTimeOff
			err := row.Scan(&t.ID, &t.StartsOn, &t.EndsOn, &t.Note)
			return t, err
		})
		return err
	})
	if s.writeScheduleError(w, err, "get staff schedule") {
		return
	}
	if out.Days == nil {
		out.Days = []staffDay{}
	}
	if out.TimeOff == nil {
		out.TimeOff = []staffTimeOff{}
	}
	writeJSON(w, http.StatusOK, out)
}

func validTime(s string) bool {
	_, err := time.Parse(timeLayout, s)
	return err == nil && len(s) == 5
}

// validate: custom=false clears the schedule (back to the business hours).
func validateStaffDays(custom bool, days []staffDay) error {
	if !custom {
		return nil
	}
	seen := map[int]bool{}
	for _, d := range days {
		if d.DayOfWeek < 0 || d.DayOfWeek > 6 || seen[d.DayOfWeek] || !validTime(d.Start) || !validTime(d.End) || d.Start >= d.End {
			return errStaffScheduleInvalid
		}
		seen[d.DayOfWeek] = true
		if (d.BreakStart == nil) != (d.BreakEnd == nil) {
			return errStaffScheduleInvalid
		}
		if d.BreakStart != nil {
			bs, be := *d.BreakStart, *d.BreakEnd
			if !validTime(bs) || !validTime(be) || bs >= be || bs < d.Start || be > d.End {
				return errStaffScheduleInvalid
			}
		}
	}
	return nil
}

// handlePutStaffSchedule: PUT /team/members/{id}/schedule {"custom", "days"}.
func (s *Server) handlePutStaffSchedule(w http.ResponseWriter, r *http.Request) {
	claims, ctx, userID := claimsFrom(r), r.Context(), r.PathValue("id")
	var in struct {
		Custom bool       `json:"custom"`
		Days   []staffDay `json:"days"`
	}
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if err := validateStaffDays(in.Custom, in.Days); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}
	if err := s.checkActiveMember(ctx, claims.CompanyID, userID); err != nil {
		s.writeScheduleError(w, err, "put staff schedule")
		return
	}
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "DELETE FROM staff_schedules WHERE user_id = $1", userID); err != nil {
			return err
		}
		if !in.Custom {
			return nil
		}
		for _, d := range in.Days {
			if _, err := tx.Exec(ctx, `
				INSERT INTO staff_schedules (company_id, user_id, day_of_week, starts_at, ends_at, break_start, break_end)
				VALUES ($1, $2, $3, $4::time, $5::time, $6::time, $7::time)`,
				claims.CompanyID, userID, d.DayOfWeek, d.Start, d.End, d.BreakStart, d.BreakEnd); err != nil {
				return err
			}
		}
		return nil
	})
	if s.writeScheduleError(w, err, "put staff schedule") {
		return
	}
	s.handleGetStaffSchedule(w, r)
}

// handleAddTimeOff: POST /team/members/{id}/time-off {"startsOn", "endsOn", "note"}.
func (s *Server) handleAddTimeOff(w http.ResponseWriter, r *http.Request) {
	claims, ctx, userID := claimsFrom(r), r.Context(), r.PathValue("id")
	var in staffTimeOff
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	from, err1 := time.Parse(dateLayout, in.StartsOn)
	to, err2 := time.Parse(dateLayout, in.EndsOn)
	if err1 != nil || err2 != nil || to.Before(from) || to.Sub(from) > 366*24*time.Hour ||
		(in.Note != nil && utf8.RuneCountInString(*in.Note) > 200) {
		writeError(w, http.StatusBadRequest, errStaffTimeOffInvalid)
		return
	}
	if err := s.checkActiveMember(ctx, claims.CompanyID, userID); err != nil {
		s.writeScheduleError(w, err, "add time off")
		return
	}
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `INSERT INTO staff_time_off (company_id, user_id, starts_on, ends_on, note)
			VALUES ($1, $2, $3, $4, $5) RETURNING id`, claims.CompanyID, userID, in.StartsOn, in.EndsOn, in.Note).Scan(&in.ID)
	})
	if s.writeScheduleError(w, err, "add time off") {
		return
	}
	writeJSON(w, http.StatusCreated, in)
}

// handleDeleteTimeOff: DELETE /team/time-off/{id}.
func (s *Server) handleDeleteTimeOff(w http.ResponseWriter, r *http.Request) {
	claims, ctx := claimsFrom(r), r.Context()
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "DELETE FROM staff_time_off WHERE id = $1", r.PathValue("id"))
		if err == nil && tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return err
	})
	if s.writeScheduleError(w, err, "delete time off") {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) writeScheduleError(w http.ResponseWriter, err error, action string) bool {
	if err == nil {
		return false
	}
	if writeHTTPError(w, err) {
		return true
	}
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errNotFound)
		return true
	}
	s.logger.Error(action, "err", err)
	writeError(w, http.StatusInternalServerError, errInternal)
	return true
}

// staffUnavailability adds, as busy time, what each professional doesn't work on that day: outside their
// own hours, their break, a day off. Runs inside WithTenant. day is midnight in the company's time zone.
func staffUnavailability(ctx context.Context, tx pgx.Tx, day time.Time, ids []string, busy map[string][]busyInterval) error {
	allDay := busyInterval{start: day, end: day.AddDate(0, 0, 1)}
	at := func(hhmm string) time.Time {
		t, _ := time.ParseInLocation(dateLayout+" "+timeLayout, day.Format(dateLayout)+" "+hhmm, day.Location())
		return t
	}

	off := map[string]bool{}
	rows, err := tx.Query(ctx, `SELECT DISTINCT user_id FROM staff_time_off
		WHERE user_id = ANY ($1) AND $2::date BETWEEN starts_on AND ends_on`, ids, day.Format(dateLayout))
	if err != nil {
		return err
	}
	var id string
	if _, err := pgx.ForEachRow(rows, []any{&id}, func() error { off[id] = true; return nil }); err != nil {
		return err
	}

	custom := map[string]bool{}
	rows, err = tx.Query(ctx, "SELECT DISTINCT user_id FROM staff_schedules WHERE user_id = ANY ($1)", ids)
	if err != nil {
		return err
	}
	if _, err := pgx.ForEachRow(rows, []any{&id}, func() error { custom[id] = true; return nil }); err != nil {
		return err
	}

	today := map[string]staffDay{}
	rows, err = tx.Query(ctx, `
		SELECT user_id, to_char(starts_at, 'HH24:MI'), to_char(ends_at, 'HH24:MI'), to_char(break_start, 'HH24:MI'), to_char(break_end, 'HH24:MI')
		FROM staff_schedules WHERE user_id = ANY ($1) AND day_of_week = $2`, ids, int(day.Weekday()))
	if err != nil {
		return err
	}
	var d staffDay
	if _, err := pgx.ForEachRow(rows, []any{&id, &d.Start, &d.End, &d.BreakStart, &d.BreakEnd}, func() error {
		today[id] = d
		return nil
	}); err != nil {
		return err
	}

	for _, id := range ids {
		row, works := today[id]
		switch {
		case off[id], custom[id] && !works:
			busy[id] = append(busy[id], allDay)
		case works:
			busy[id] = append(busy[id], busyInterval{start: allDay.start, end: at(row.Start)}, busyInterval{start: at(row.End), end: allDay.end})
			if row.BreakStart != nil && row.BreakEnd != nil {
				busy[id] = append(busy[id], busyInterval{start: at(*row.BreakStart), end: at(*row.BreakEnd)})
			}
		}
	}
	return nil
}
