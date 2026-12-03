package httpapi

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// PDF exports. Period and row count are limited by plan, and builds go through s.exports
// (exportlimits.go). The PDF is built in memory first, so an error never sends half a file.

// exportContext is what every export needs: the reader's language and the company's details.
type exportContext struct {
	locale, companyName, currency string
	loc                           *time.Location
}

func loadExportContext(ctx context.Context, tx pgx.Tx, userID, companyID string) (exportContext, error) {
	var e exportContext
	var tz string
	// users and companies have no RLS: filtered by the token's ids
	err := tx.QueryRow(ctx, `
		SELECT u.locale, c.name, c.currency, c.timezone
		FROM users u, companies c
		WHERE u.id = $1 AND c.id = $2`, userID, companyID).Scan(&e.locale, &e.companyName, &e.currency, &tz)
	if err != nil {
		return e, err
	}
	if e.loc, err = time.LoadLocation(tz); err != nil {
		e.loc = time.UTC
	}
	return e, nil
}

// parseExportRange reads ?start=&end= (inclusive days, company time zone). ok is false when both are empty.
func parseExportRange(r *http.Request, loc *time.Location, limits exportLimits) (from, to time.Time, ok bool, herr *httpError) {
	q := r.URL.Query()
	startStr, endStr := strings.TrimSpace(q.Get("start")), strings.TrimSpace(q.Get("end"))
	if startStr == "" && endStr == "" {
		return from, to, false, nil
	}
	from, errA := time.ParseInLocation(dateLayout, startStr, loc)
	to, errB := time.ParseInLocation(dateLayout, endStr, loc)
	if errA != nil || errB != nil || to.Before(from) {
		return from, to, false, newHTTPError(http.StatusBadRequest, errExportInvalidRange)
	}
	return from, to, true, checkExportRange(from, to, limits)
}

// Every export runs in three steps: validate with cheap queries, take a slot (counts against the daily
// quota), then load the rows and build the PDF. A bad request never uses a slot or the quota.

// exportLimitsOrFail loads the plan limits. On failure it has written the response.
func (s *Server) exportLimitsOrFail(w http.ResponseWriter, r *http.Request, companyID string) (exportLimits, bool) {
	limits, err := s.loadExportLimits(r.Context(), companyID)
	if err != nil {
		s.logger.Error("export: plan limits", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return limits, false
	}
	return limits, true
}

// takeExportSlot waits for a slot in the export queue. On failure it has written the response (429).
func (s *Server) takeExportSlot(w http.ResponseWriter, r *http.Request, companyID string, limits exportLimits) (release func(), ok bool) {
	release, refused := s.exports.acquire(r.Context(), companyID, limits.PerDay, s.companyLocation(r.Context(), companyID))
	switch refused {
	case exportBusy:
		w.Header().Set("Retry-After", "5")
		writeError(w, http.StatusTooManyRequests, errExportBusy)
		return nil, false
	case exportQuota:
		max := strconv.Itoa(limits.PerDay)
		writeErrorParams(w, http.StatusTooManyRequests, errExportDailyLimit,
			"You reached the limit of "+max+" exports per day of your plan", map[string]string{"max": max})
		return nil, false
	}
	return release, true
}

// writeExportError writes the error of a validation or query step and reports whether there was one.
func (s *Server) writeExportError(w http.ResponseWriter, err error, what string) bool {
	if err == nil {
		return false
	}
	if !writeHTTPError(w, err) {
		s.logger.Error(what, "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
	}
	return true
}

func writePDF(w http.ResponseWriter, filename string, body *bytes.Buffer) {
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "no-store") // personal data
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body.Bytes())
}

// handleExportClientsPDF: GET /clients/export/pdf?q=&start=&end=. Owner/admin only: it's the client base.
// start/end (optional) filter by the day the client was registered.
func (s *Server) handleExportClientsPDF(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	pattern := searchPattern(r)
	query := strings.TrimSpace(strings.ToValidUTF8(r.URL.Query().Get("q"), ""))

	limits, ok := s.exportLimitsOrFail(w, r, claims.CompanyID)
	if !ok {
		return
	}

	ctx := r.Context()
	var ec exportContext
	var from, to time.Time
	var hasRange bool
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var err error
		if ec, err = loadExportContext(ctx, tx, claims.Subject, claims.CompanyID); err != nil {
			return err
		}
		var herr *httpError
		if from, to, hasRange, herr = parseExportRange(r, ec.loc, limits); herr != nil {
			return herr
		}
		return nil
	})
	if s.writeExportError(w, err, "export clients pdf: validate") {
		return
	}

	release, ok := s.takeExportSlot(w, r, claims.CompanyID, limits)
	if !ok {
		return
	}
	defer release()

	var rows []clientResponse
	err = database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var start, end *time.Time
		if hasRange {
			next := to.AddDate(0, 0, 1)
			start, end = &from, &next
		}
		res, err := tx.Query(ctx, `
			SELECT id, name, email, phone, status, created_at
			FROM customers
			WHERE (name ILIKE $1 OR email ILIKE $1)
			  AND ($2::timestamptz IS NULL OR created_at >= $2)
			  AND ($3::timestamptz IS NULL OR created_at < $3)
			ORDER BY lower(name), id
			LIMIT $4`, pattern, start, end, limits.MaxRows+1)
		if err != nil {
			return err
		}
		rows, err = pgx.CollectRows(res, pgx.RowToStructByName[clientResponse])
		return err
	})
	if s.writeExportError(w, err, "export clients pdf") {
		return
	}

	truncated := len(rows) > limits.MaxRows
	if truncated {
		rows = rows[:limits.MaxRows]
	}
	t := func(key string) string { return pdfText(ec.locale, key) }
	report := pdfReport{
		title:  t("clients.title"),
		locale: ec.locale,
		columns: []pdfColumn{
			{t("clients.name"), 3, "L"}, {t("clients.phone"), 2, "L"}, {t("clients.email"), 3.2, "L"},
			{t("clients.status"), 1.2, "L"}, {t("clients.since"), 1.6, "L"},
		},
		generated: time.Now().In(ec.loc),
	}
	subtitle := []string{ec.companyName}
	if hasRange {
		subtitle = append(subtitle, fmt.Sprintf(t("registered"), formatDate(from, ec.locale), formatDate(to, ec.locale)))
	}
	if query != "" {
		subtitle = append(subtitle, fmt.Sprintf(t("search"), query))
	}
	report.subtitle = strings.Join(subtitle, " · ")
	for _, c := range rows {
		report.rows = append(report.rows, []string{
			c.Name, deref(c.Phone), deref(c.Email), t(c.Status), formatDate(c.CreatedAt.In(ec.loc), ec.locale),
		})
	}
	report.summary = []string{fmt.Sprintf(t("clients.count"), len(rows))}
	if truncated {
		report.summary = append(report.summary, fmt.Sprintf(t("truncated"), limits.MaxRows))
	}

	var buf bytes.Buffer
	if err := renderPDF(&buf, report); err != nil {
		s.logger.Error("export clients pdf: render", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writePDF(w, pdfFilename(t("clients.title"), report.generated.Format(dateLayout)), &buf)
}

// handleExportAppointmentsPDF: GET /appointments/export/pdf?start=&end=&staff_id=. Everyone can print the
// schedule; prices and totals only go to owner/admin (same rule as the screen).
func (s *Server) handleExportAppointmentsPDF(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	staffID := strings.TrimSpace(r.URL.Query().Get("staff_id"))
	withMoney := isManager(claims.Role)

	limits, ok := s.exportLimitsOrFail(w, r, claims.CompanyID)
	if !ok {
		return
	}

	ctx := r.Context()
	var ec exportContext
	var from, to time.Time
	var staffName string
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		var err error
		if ec, err = loadExportContext(ctx, tx, claims.Subject, claims.CompanyID); err != nil {
			return err
		}
		var hasRange bool
		var herr *httpError
		if from, to, hasRange, herr = parseExportRange(r, ec.loc, limits); herr != nil {
			return herr
		}
		if !hasRange { // the schedule always needs a period
			return newHTTPError(http.StatusBadRequest, errExportInvalidRange)
		}
		if staffID != "" {
			// memberships has no RLS: filter by company
			err = tx.QueryRow(ctx, `
				SELECT u.name FROM memberships m JOIN users u ON u.id = m.user_id
				WHERE m.company_id = $1 AND m.user_id = $2`, claims.CompanyID, staffID).Scan(&staffName)
			if isNotFound(err) {
				return newHTTPError(http.StatusBadRequest, errStaffNotFound)
			}
			if err != nil {
				return err
			}
		}
		return nil
	})
	if s.writeExportError(w, err, "export appointments pdf: validate") {
		return
	}

	release, ok := s.takeExportSlot(w, r, claims.CompanyID, limits)
	if !ok {
		return
	}
	defer release()

	var rows []appointmentRow
	err = database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		res, err := tx.Query(ctx, appointmentSelect+`
			WHERE a.starts_at >= $1 AND a.starts_at < $2 AND ($3::uuid IS NULL OR a.staff_user_id = $3)
			ORDER BY a.starts_at, a.id
			LIMIT $4`, from, to.AddDate(0, 0, 1), nullIfEmpty(staffID), limits.MaxRows+1)
		if err != nil {
			return err
		}
		rows, err = pgx.CollectRows(res, pgx.RowToStructByName[appointmentRow])
		return err
	})
	if s.writeExportError(w, err, "export appointments pdf") {
		return
	}

	truncated := len(rows) > limits.MaxRows
	if truncated {
		rows = rows[:limits.MaxRows]
	}
	t := func(key string) string { return pdfText(ec.locale, key) }
	report := pdfReport{
		landscape: true,
		title:     t("appointments.title"),
		locale:    ec.locale,
		columns: []pdfColumn{
			{t("appointments.date"), 1.4, "L"}, {t("appointments.time"), 1.2, "L"}, {t("appointments.client"), 2.6, "L"},
			{t("appointments.service"), 2.4, "L"}, {t("appointments.staff"), 2, "L"}, {t("appointments.status"), 1.4, "L"},
		},
		generated: time.Now().In(ec.loc),
	}
	if withMoney {
		report.columns = append(report.columns, pdfColumn{t("appointments.price"), 1.3, "R"})
	}
	subtitle := []string{ec.companyName, fmt.Sprintf(t("period"), formatDate(from, ec.locale), formatDate(to, ec.locale))}
	if staffName != "" {
		subtitle = append(subtitle, fmt.Sprintf(t("staff"), staffName))
	}
	report.subtitle = strings.Join(subtitle, " · ")

	var inactive int
	var completed, expected int64
	for _, a := range rows {
		start, end := a.StartsAt.In(ec.loc), a.EndsAt.In(ec.loc)
		row := []string{
			formatDate(start, ec.locale), start.Format(timeLayout) + "–" + end.Format(timeLayout),
			a.ClientName, a.ServiceName, deref(a.StaffName), t(a.Status),
		}
		if withMoney {
			row = append(row, formatMoney(a.PriceCents, ec.currency, ec.locale))
		}
		report.rows = append(report.rows, row)
		switch {
		case isInactiveStatus(a.Status):
			inactive++
		case a.Status == "COMPLETED":
			completed += a.PriceCents
		default:
			expected += a.PriceCents
		}
	}
	report.summary = []string{fmt.Sprintf(t("appointments.count"), len(rows)-inactive, inactive)}
	if withMoney {
		report.summary = append(report.summary, fmt.Sprintf(t("appointments.money"),
			formatMoney(completed, ec.currency, ec.locale), formatMoney(expected, ec.currency, ec.locale)))
	}
	if truncated {
		report.summary = append(report.summary, fmt.Sprintf(t("truncated"), limits.MaxRows))
	}

	var buf bytes.Buffer
	if err := renderPDF(&buf, report); err != nil {
		s.logger.Error("export appointments pdf: render", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writePDF(w, pdfFilename(t("appointments.title"), from.Format(dateLayout), to.Format(dateLayout)), &buf)
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
