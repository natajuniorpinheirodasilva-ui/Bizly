package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	minAppointmentDuration = 5
	maxAppointmentDuration = 480 // same cap as a service
	maxRangeDays           = 93
	// a 93-day range of a large team can be big; this bounds the response
	maxAppointmentsInRange = 2000
	latestAppointments     = 50
	clientHistoryLimit     = 100

	dateLayout = "2006-01-02"
	timeLayout = "15:04"
)

var appointmentStatuses = map[string]bool{
	"SCHEDULED": true, "CONFIRMED": true, "COMPLETED": true, "CANCELLED": true, "NO_SHOW": true,
}

// cancelled and no-show appointments don't hold the time slot
func isInactiveStatus(s string) bool { return s == "CANCELLED" || s == "NO_SHOW" }

// appointmentInput is the body of create and update. Optional fields fall back to the service
// (duration, price), to the caller (staff) or to "SCHEDULED" (status).
type appointmentInput struct {
	CustomerID        *string  `json:"customerId"` // an existing client, or
	ClientName        *string  `json:"clientName"` // a walk-in name
	ServiceID         *string  `json:"serviceId"`  // nil = the "general appointment" service
	StaffID           *string  `json:"staffId"`    // nil = the logged user
	Date              string   `json:"date"`       // YYYY-MM-DD, company time zone
	Time              string   `json:"time"`       // HH:MM, company time zone
	Duration          *int     `json:"duration"`   // minutes
	Price             *float64 `json:"price"`
	Status            string   `json:"status"`
	Notes             *string  `json:"notes"`
	AllowOutsideHours bool     `json:"allowOutsideHours"`
}

func (in *appointmentInput) normalize() {
	trim := func(p **string) {
		if *p == nil {
			return
		}
		v := strings.TrimSpace(**p)
		if v == "" {
			*p = nil
			return
		}
		*p = &v
	}
	trim(&in.CustomerID)
	trim(&in.ClientName)
	trim(&in.ServiceID)
	trim(&in.StaffID)
	trim(&in.Notes)
	in.Date = strings.TrimSpace(in.Date)
	in.Time = strings.TrimSpace(in.Time)
	if in.Status == "" {
		in.Status = "SCHEDULED"
	}
}

func (in appointmentInput) validate() error {
	switch {
	case in.CustomerID == nil && in.ClientName == nil:
		return errAppointmentClientRequired
	case in.ClientName != nil && utf8.RuneCountInString(*in.ClientName) > 120:
		return errAppointmentClientNameTooLong
	case in.Duration != nil && (*in.Duration < minAppointmentDuration || *in.Duration > maxAppointmentDuration):
		return errAppointmentInvalidDuration
	case in.Price != nil && (*in.Price < 0 || *in.Price > maxServicePrice):
		return errAppointmentInvalidPrice
	case !appointmentStatuses[in.Status]:
		return errAppointmentInvalidStatus
	case in.Notes != nil && utf8.RuneCountInString(*in.Notes) > 1000:
		return errAppointmentNotesTooLong
	}
	return nil
}

type appointmentRow struct {
	ID          string    `db:"id"`
	CustomerID  *string   `db:"customer_id"`
	ClientName  string    `db:"client_name"`
	ClientEmail *string   `db:"client_email"`
	ClientPhone *string   `db:"client_phone"`
	ClientNotes *string   `db:"client_notes"`
	ServiceID   string    `db:"service_id"`
	ServiceName string    `db:"service_name"`
	StaffID     *string   `db:"staff_id"`
	StaffName   *string   `db:"staff_name"`
	StartsAt    time.Time `db:"starts_at"`
	EndsAt      time.Time `db:"ends_at"`
	PriceCents  int64     `db:"price_cents"`
	Status      string    `db:"status"`
	Notes       *string   `db:"notes"`
	Source      string    `db:"source"`
	// a WhatsApp reminder was sent (the panel's list of tomorrow's reminders)
	ReminderSentAt *time.Time `db:"reminder_sent_at"`
}

// Field names follow what the schedule screen already reads (camelCase).
type appointmentResponse struct {
	ID          string  `json:"id"`
	CustomerID  *string `json:"customerId"`
	ClientName  string  `json:"clientName"`
	ClientEmail *string `json:"clientEmail"`
	ClientPhone *string `json:"clientPhone"`
	ClientNotes *string `json:"clientNotes"` // the client's own notes, for whoever attends
	ServiceID   string  `json:"serviceId"`
	ServiceName string  `json:"serviceName"`
	StaffID     *string `json:"staffId"`
	StaffName   *string `json:"staffName"`
	Date        string  `json:"date"`
	Time        string  `json:"time"`
	EndTime     string  `json:"endTime"`
	Duration    int     `json:"duration"`
	Price       float64 `json:"price"`
	Status      string  `json:"status"`
	Notes       *string `json:"notes"`
	// ONLINE = booked by the client through the link; STAFF = by the team in the panel
	Source         string     `json:"source"`
	ReminderSentAt *time.Time `json:"reminderSentAt"`
}

func (r appointmentRow) response(loc *time.Location) appointmentResponse {
	start, end := r.StartsAt.In(loc), r.EndsAt.In(loc)
	return appointmentResponse{
		ID:          r.ID,
		CustomerID:  r.CustomerID,
		ClientName:  r.ClientName,
		ClientEmail: r.ClientEmail,
		ClientPhone: r.ClientPhone,
		ClientNotes: r.ClientNotes,
		ServiceID:   r.ServiceID,
		ServiceName: r.ServiceName,
		StaffID:     r.StaffID,
		StaffName:   r.StaffName,
		Date:        start.Format(dateLayout),
		Time:        start.Format(timeLayout),
		EndTime:     end.Format(timeLayout),
		Duration:    int(end.Sub(start).Minutes()),
		Price:       centsToAmount(r.PriceCents),
		Status:      r.Status,
		Notes:       r.Notes,
		Source:      r.Source,

		ReminderSentAt: r.ReminderSentAt,
	}
}

// one query with joins: client, service and professional names come along (no query per row)
const appointmentSelect = `
	SELECT a.id, a.customer_id, COALESCE(c.name, a.client_name) AS client_name,
	       c.email AS client_email, c.phone AS client_phone, c.notes AS client_notes,
	       a.service_id, s.name AS service_name,
	       a.staff_user_id AS staff_id, u.name AS staff_name,
	       a.starts_at, a.ends_at, a.price_cents, a.status, a.notes, a.source, a.reminder_sent_at
	FROM appointments a
	JOIN services s ON s.id = a.service_id
	LEFT JOIN customers c ON c.id = a.customer_id
	LEFT JOIN users u ON u.id = a.staff_user_id`

type companyPrefs struct {
	loc             *time.Location
	defaultDuration int
}

// loadCompanyPrefs reads the company's time zone, so "10:00" means 10:00 where the business is.
func loadCompanyPrefs(ctx context.Context, tx pgx.Tx, companyID string) (companyPrefs, error) {
	var tz string
	var p companyPrefs
	err := tx.QueryRow(ctx, "SELECT timezone, default_duration_min FROM companies WHERE id = $1", companyID).
		Scan(&tz, &p.defaultDuration)
	if err != nil {
		return p, err
	}
	p.loc, err = time.LoadLocation(tz)
	if err != nil {
		p.loc = time.UTC
	}
	return p, nil
}

func loadAppointment(ctx context.Context, tx pgx.Tx, id string) (appointmentRow, error) {
	rows, err := tx.Query(ctx, appointmentSelect+" WHERE a.id = $1", id)
	if err != nil {
		return appointmentRow{}, err
	}
	return pgx.CollectOneRow(rows, pgx.RowToStructByName[appointmentRow])
}

// handleListAppointments:
//   - ?start=YYYY-MM-DD&end=YYYY-MM-DD → that period (inclusive), oldest first, at most 93 days
//   - ?customer_id=... → that client's history, newest first
//   - nothing → the latest appointments (overview page)
func (s *Server) handleListAppointments(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	q := r.URL.Query()
	startStr, endStr, customerID := q.Get("start"), q.Get("end"), q.Get("customer_id")

	ctx := r.Context()
	var prefs companyPrefs
	rows := []appointmentRow{}
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var err error
		if prefs, err = loadCompanyPrefs(ctx, tx, claims.CompanyID); err != nil {
			return err
		}

		var res pgx.Rows
		switch {
		case startStr != "" || endStr != "":
			from, errA := time.ParseInLocation(dateLayout, startStr, prefs.loc)
			to, errB := time.ParseInLocation(dateLayout, endStr, prefs.loc)
			if errA != nil || errB != nil || to.Before(from) {
				return newHTTPError(http.StatusBadRequest, errAppointmentInvalidRange)
			}
			to = to.AddDate(0, 0, 1) // inclusive end
			if to.Sub(from) > maxRangeDays*24*time.Hour {
				return newHTTPError(http.StatusBadRequest, errAppointmentRangeTooLong)
			}
			res, err = tx.Query(ctx, appointmentSelect+`
				WHERE a.starts_at >= $1 AND a.starts_at < $2
				ORDER BY a.starts_at, a.id
				LIMIT $3`, from, to, maxAppointmentsInRange)
		case customerID != "":
			res, err = tx.Query(ctx, appointmentSelect+`
				WHERE a.customer_id = $1
				ORDER BY a.starts_at DESC, a.id
				LIMIT $2`, customerID, clientHistoryLimit)
		default:
			res, err = tx.Query(ctx, appointmentSelect+`
				ORDER BY a.starts_at DESC, a.id
				LIMIT $1`, latestAppointments)
		}
		if err != nil {
			return err
		}
		rows, err = pgx.CollectRows(res, pgx.RowToStructByName[appointmentRow])
		return err
	})
	if writeHTTPError(w, err) {
		return
	}
	if isNotFound(err) { // malformed customer_id
		writeJSON(w, http.StatusOK, []appointmentResponse{})
		return
	}
	if err != nil {
		s.logger.Error("list appointments", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	out := make([]appointmentResponse, len(rows))
	for i, row := range rows {
		out[i] = row.response(prefs.loc)
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateAppointment(w http.ResponseWriter, r *http.Request) {
	s.saveAppointment(w, r, "")
}

func (s *Server) handleUpdateAppointment(w http.ResponseWriter, r *http.Request) {
	s.saveAppointment(w, r, r.PathValue("id"))
}

// saveAppointment creates (id == "") or replaces an appointment.
func (s *Server) saveAppointment(w http.ResponseWriter, r *http.Request, id string) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	var in appointmentInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	in.normalize()
	if err := in.validate(); err != nil {
		writeError(w, http.StatusBadRequest, asAPIError(err))
		return
	}

	ctx := r.Context()
	var prefs companyPrefs
	var saved appointmentRow
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var err error
		if prefs, err = loadCompanyPrefs(ctx, tx, claims.CompanyID); err != nil {
			return err
		}

		var current *appointmentRow
		if id != "" {
			row, err := loadAppointment(ctx, tx, id)
			if err != nil {
				return err // not found → 404 below
			}
			current = &row
		}

		// client: a record (name read from it) or a walk-in name
		var customerID *string
		clientName := ""
		if in.CustomerID != nil {
			if err := tx.QueryRow(ctx, "SELECT name FROM customers WHERE id = $1", *in.CustomerID).Scan(&clientName); err != nil {
				if isNotFound(err) {
					return newHTTPError(http.StatusNotFound, errClientNotFound)
				}
				return err
			}
			customerID = in.CustomerID
		} else {
			clientName = *in.ClientName
		}

		svc, err := resolveService(ctx, tx, claims.CompanyID, claims.Subject, in.ServiceID, prefs, current)
		if err != nil {
			return err
		}

		staffID := claims.Subject
		if in.StaffID != nil {
			staffID = *in.StaffID
		} else if current != nil && current.StaffID != nil {
			staffID = *current.StaffID
		}
		if err := checkStaff(ctx, tx, claims.CompanyID, staffID); err != nil {
			return err
		}
		mine := []*string{&staffID}
		if current != nil {
			mine = append(mine, current.StaffID)
		}
		if err := checkOwnSchedule(ctx, tx, claims.Role, claims.Subject, claims.CompanyID, mine...); err != nil {
			return err
		}

		start, err := time.ParseInLocation(dateLayout+" "+timeLayout, in.Date+" "+in.Time, prefs.loc)
		if err != nil {
			return newHTTPError(http.StatusBadRequest, errAppointmentInvalidDateTime)
		}
		duration := svc.durationMin
		if in.Duration != nil {
			duration = *in.Duration
		}
		end := start.Add(time.Duration(duration) * time.Minute)

		priceCents := svc.priceCents
		if in.Price != nil {
			priceCents = amountToCents(*in.Price)
		}

		if !isInactiveStatus(in.Status) {
			if err := checkConflict(ctx, tx, staffID, start, end, id, prefs.loc); err != nil {
				return err
			}
			if !in.AllowOutsideHours {
				if err := checkBusinessHours(ctx, tx, start, end, prefs.loc); err != nil {
					return err
				}
				if err := checkStaffHours(ctx, tx, staffID, start, end, prefs.loc); err != nil {
					return err
				}
			}
		}

		if id == "" {
			err = tx.QueryRow(ctx, `
				INSERT INTO appointments (company_id, customer_id, client_name, service_id, staff_user_id, created_by,
				                          starts_at, ends_at, status, price_cents, notes)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
				RETURNING id`,
				claims.CompanyID, customerID, clientName, svc.id, staffID, claims.Subject,
				start, end, in.Status, priceCents, in.Notes).Scan(&id)
		} else {
			_, err = tx.Exec(ctx, `
				UPDATE appointments
				SET customer_id = $1, client_name = $2, service_id = $3, staff_user_id = $4,
				    starts_at = $5, ends_at = $6, status = $7, price_cents = $8, notes = $9
				WHERE id = $10`,
				customerID, clientName, svc.id, staffID, start, end, in.Status, priceCents, in.Notes, id)
		}
		if err != nil {
			return err
		}

		saved, err = loadAppointment(ctx, tx, id)
		return err
	})
	if s.writeAppointmentError(w, err, "save appointment") {
		return
	}

	status := http.StatusOK
	if r.Method == http.MethodPost {
		status = http.StatusCreated
	}
	writeJSON(w, status, saved.response(prefs.loc))
}

type resolvedService struct {
	id          string
	durationMin int
	priceCents  int64
}

// resolveService loads the chosen service, refusing deactivated ones unless the appointment
// already used it. Without a service, it uses (or creates) the company's "general appointment".
func resolveService(ctx context.Context, tx pgx.Tx, companyID, userID string, serviceID *string, prefs companyPrefs, current *appointmentRow) (resolvedService, error) {
	var svc resolvedService
	if serviceID != nil {
		var active bool
		err := tx.QueryRow(ctx, "SELECT id, duration_min, price_cents, is_active FROM services WHERE id = $1", *serviceID).
			Scan(&svc.id, &svc.durationMin, &svc.priceCents, &active)
		if isNotFound(err) {
			return svc, newHTTPError(http.StatusNotFound, errServiceNotFound)
		}
		if err != nil {
			return svc, err
		}
		keepsCurrent := current != nil && current.ServiceID == svc.id
		if !active && !keepsCurrent {
			return svc, newHTTPError(http.StatusBadRequest, errAppointmentServiceInactive)
		}
		return svc, nil
	}

	var locale string
	if err := tx.QueryRow(ctx, "SELECT locale FROM users WHERE id = $1", userID).Scan(&locale); err != nil {
		return svc, err
	}
	name := generalServiceName(locale)
	err := tx.QueryRow(ctx, "SELECT id, duration_min, price_cents FROM services WHERE name = $1 ORDER BY created_at LIMIT 1", name).
		Scan(&svc.id, &svc.durationMin, &svc.priceCents)
	if err == nil {
		return svc, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return svc, err
	}
	err = tx.QueryRow(ctx, `
		INSERT INTO services (company_id, name, duration_min, price_cents) VALUES ($1, $2, $3, 0)
		RETURNING id, duration_min, price_cents`, companyID, name, prefs.defaultDuration).
		Scan(&svc.id, &svc.durationMin, &svc.priceCents)
	return svc, err
}

// generalServiceName is created in the language of the user who booked first.
func generalServiceName(locale string) string {
	if locale == "pt-BR" {
		return "Atendimento geral"
	}
	return "General appointment"
}

func checkStaff(ctx context.Context, tx pgx.Tx, companyID, staffID string) error {
	var ok bool
	err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM memberships WHERE company_id = $1 AND user_id = $2 AND removed_at IS NULL)", companyID, staffID).Scan(&ok)
	if isNotFound(err) || (err == nil && !ok) {
		return newHTTPError(http.StatusBadRequest, errStaffNotFound)
	}
	return err
}

// checkConflict finds an active appointment of the same professional overlapping [start, end).
func checkConflict(ctx context.Context, tx pgx.Tx, staffID string, start, end time.Time, excludeID string, loc *time.Location) error {
	var exclude *string
	if excludeID != "" {
		exclude = &excludeID
	}
	var name string
	var cStart, cEnd time.Time
	err := tx.QueryRow(ctx, `
		SELECT COALESCE(c.name, a.client_name), a.starts_at, a.ends_at
		FROM appointments a
		LEFT JOIN customers c ON c.id = a.customer_id
		WHERE a.staff_user_id = $1
		  AND a.status NOT IN ('CANCELLED', 'NO_SHOW')
		  AND a.starts_at < $3 AND a.ends_at > $2
		  AND ($4::uuid IS NULL OR a.id <> $4::uuid)
		ORDER BY a.starts_at
		LIMIT 1`, staffID, start, end, exclude).Scan(&name, &cStart, &cEnd)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	from, to := cStart.In(loc).Format(timeLayout), cEnd.In(loc).Format(timeLayout)
	return &httpError{
		status: http.StatusConflict,
		err:    errAppointmentConflict,
		detail: fmt.Sprintf("This time overlaps with %s (%s–%s)", name, from, to),
		params: map[string]string{"name": name, "start": from, "end": to},
	}
}

// checkBusinessHours: with hours configured, the appointment must fit the day's hours and not
// cross midnight. Without any configured hours, every time is allowed.
func checkBusinessHours(ctx context.Context, tx pgx.Tx, start, end time.Time, loc *time.Location) error {
	rows, err := tx.Query(ctx, "SELECT day_of_week, to_char(opens_at, 'HH24:MI'), to_char(closes_at, 'HH24:MI') FROM business_hours")
	if err != nil {
		return err
	}
	type hours struct {
		day         int
		open, close string
	}
	all, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (hours, error) {
		var h hours
		err := row.Scan(&h.day, &h.open, &h.close)
		return h, err
	})
	if err != nil || len(all) == 0 {
		return err
	}

	localStart, localEnd := start.In(loc), end.In(loc)
	var today *hours
	for i := range all {
		if all[i].day == int(localStart.Weekday()) { // Go's Weekday: 0 = Sunday, same as the table
			today = &all[i]
		}
	}
	if today == nil {
		return newHTTPError(http.StatusBadRequest, errAppointmentClosedDay)
	}

	from, to := localStart.Format(timeLayout), localEnd.Format(timeLayout)
	sameDay := localEnd.Format(dateLayout) == localStart.Format(dateLayout)
	if !sameDay || from < today.open || to > today.close {
		return &httpError{
			status: http.StatusBadRequest,
			err:    errAppointmentOutsideHours,
			detail: fmt.Sprintf("Outside business hours (%s–%s)", today.open, today.close),
			params: map[string]string{"start": today.open, "end": today.close},
		}
	}
	return nil
}

// checkStaffHours: the professional's own hours, break and days off (only set by managers on the Team
// page). The panel may still book outside them with allowOutsideHours, e.g. to fit someone in.
func checkStaffHours(ctx context.Context, tx pgx.Tx, staffID string, start, end time.Time, loc *time.Location) error {
	if staffID == "" {
		return nil
	}
	local := start.In(loc)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	busy := map[string][]busyInterval{}
	if err := staffUnavailability(ctx, tx, day, []string{staffID}, busy); err != nil {
		return err
	}
	for _, b := range busy[staffID] {
		if b.start.Before(end) && start.Before(b.end) {
			var name string
			if err := tx.QueryRow(ctx, "SELECT name FROM users WHERE id = $1", staffID).Scan(&name); err != nil {
				return err
			}
			return &httpError{
				status: http.StatusBadRequest,
				err:    errAppointmentOutsideStaffHours,
				detail: fmt.Sprintf("%s doesn't work at this time (day off, break or outside their hours)", name),
				params: map[string]string{"name": name},
			}
		}
	}
	return nil
}

type statusInput struct {
	Status string `json:"status"`
}

func (s *Server) handleUpdateAppointmentStatus(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	id := r.PathValue("id")

	var in statusInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	if !appointmentStatuses[in.Status] {
		writeError(w, http.StatusBadRequest, errAppointmentInvalidStatus)
		return
	}

	ctx := r.Context()
	var prefs companyPrefs
	var saved appointmentRow
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var err error
		if prefs, err = loadCompanyPrefs(ctx, tx, claims.CompanyID); err != nil {
			return err
		}
		current, err := loadAppointment(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := checkOwnSchedule(ctx, tx, claims.Role, claims.Subject, claims.CompanyID, current.StaffID); err != nil {
			return err
		}
		// re-activating a cancelled/no-show appointment must not double-book the slot
		if isInactiveStatus(current.Status) && !isInactiveStatus(in.Status) && current.StaffID != nil {
			if err := checkConflict(ctx, tx, *current.StaffID, current.StartsAt, current.EndsAt, id, prefs.loc); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, "UPDATE appointments SET status = $1 WHERE id = $2", in.Status, id); err != nil {
			return err
		}
		saved, err = loadAppointment(ctx, tx, id)
		return err
	})
	if s.writeAppointmentError(w, err, "update appointment status") {
		return
	}

	writeJSON(w, http.StatusOK, saved.response(prefs.loc))
}

func (s *Server) handleDeleteAppointment(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	id := r.PathValue("id")

	ctx := r.Context()
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		current, err := loadAppointment(ctx, tx, id)
		if err != nil {
			return err
		}
		if err := checkOwnSchedule(ctx, tx, claims.Role, claims.Subject, claims.CompanyID, current.StaffID); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, "DELETE FROM appointments WHERE id = $1", id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return nil
	})
	if s.writeAppointmentError(w, err, "delete appointment") {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// writeAppointmentError maps the errors the appointment handlers can produce. It returns
// false only when err is nil.
func (s *Server) writeAppointmentError(w http.ResponseWriter, err error, action string) bool {
	if err == nil {
		return false
	}
	if writeHTTPError(w, err) {
		return true
	}
	if isNotFound(err) {
		writeError(w, http.StatusNotFound, errAppointmentNotFound)
		return true
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23P01": // appointments_no_overlap: a concurrent request took the slot
			writeError(w, http.StatusConflict, errAppointmentSlotTaken)
			return true
		case "23503": // staff not a member (composite FK)
			writeError(w, http.StatusBadRequest, errStaffNotFound)
			return true
		}
	}
	s.logger.Error(action, "err", err)
	writeError(w, http.StatusInternalServerError, errInternal)
	return true
}
