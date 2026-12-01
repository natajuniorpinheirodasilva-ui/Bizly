package httpapi

import (
	"context"
	"errors"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// Commissions: a rate per professional (memberships.commission_bps); each completed appointment keeps
// the commission of the moment it was completed (appointments.commission_cents, set by a trigger).

const (
	featureStaffReports = "staff_reports"
	maxReportDays       = 366
)

// percentToBps turns 40 or 37.5 into basis points (4000, 3750). ok is false outside 0–100.
func percentToBps(percent float64) (int, bool) {
	if math.IsNaN(percent) || percent < 0 || percent > 100 {
		return 0, false
	}
	return int(math.Round(percent * 100)), true
}

func bpsToPercent(bps int) float64 { return float64(bps) / 100 }

// hasFeature reports whether the company's plan includes a feature (the trial includes everything).
func (s *Server) hasFeature(ctx context.Context, companyID, feature string) (bool, error) {
	sub, err := s.loadSubscription(ctx, companyID)
	if errors.Is(err, errNoSubscription) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return slices.Contains(sub.Features, feature), nil
}

type commissionInput struct {
	Percent float64 `json:"percent"`
	// optional YYYY-MM-DD: also recompute completed appointments from this day on with the new rate
	ApplyFrom string `json:"apply_from"`
}

// handleSetCommission: PUT /team/members/{id}/commission. Money decision, so the owner only.
func (s *Server) handleSetCommission(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	if claims.Role != "OWNER" {
		writeError(w, http.StatusForbidden, errCommissionOwnerOnly)
		return
	}
	target := r.PathValue("id")

	var in commissionInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	bps, ok := percentToBps(in.Percent)
	if !ok {
		writeError(w, http.StatusBadRequest, errCommissionInvalidPercent)
		return
	}
	in.ApplyFrom = strings.TrimSpace(in.ApplyFrom)

	ctx := r.Context()
	var updated int64
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		// memberships has no RLS: filter by company
		tag, err := tx.Exec(ctx,
			"UPDATE memberships SET commission_bps = $1 WHERE company_id = $2 AND user_id = $3 AND removed_at IS NULL",
			bps, claims.CompanyID, target)
		if isNotFound(err) || (err == nil && tag.RowsAffected() == 0) {
			return newHTTPError(http.StatusNotFound, errTeamMemberNotFound)
		}
		if err != nil || in.ApplyFrom == "" {
			return err
		}

		prefs, err := loadCompanyPrefs(ctx, tx, claims.CompanyID)
		if err != nil {
			return err
		}
		from, err := time.ParseInLocation(dateLayout, in.ApplyFrom, prefs.loc)
		if err != nil || from.Year() < 2000 {
			return newHTTPError(http.StatusBadRequest, errCommissionInvalidDate)
		}
		tag, err = tx.Exec(ctx, `
			UPDATE appointments SET commission_cents = round(price_cents * $1 / 10000.0)
			WHERE staff_user_id = $2 AND status = 'COMPLETED' AND starts_at >= $3`, bps, target, from)
		updated = tag.RowsAffected()
		return err
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("set commission", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"commission_percent": bpsToPercent(bps), "recalculated": updated})
}

type commissionRow struct {
	StaffID      string  `json:"staffId"`
	Name         string  `json:"name"`
	Role         string  `json:"role"`
	Active       bool    `json:"active"`  // false = removed from the team, still owed for this period
	Percent      float64 `json:"percent"` // current rate
	Appointments int     `json:"appointments"`
	Revenue      float64 `json:"revenue"`
	Commission   float64 `json:"commission"` // completed: what is owed
	// scheduled or confirmed, not completed yet: an estimate at the current rate
	ExpectedAppointments int     `json:"expectedAppointments"`
	ExpectedRevenue      float64 `json:"expectedRevenue"`
	ExpectedCommission   float64 `json:"expectedCommission"`
}

type commissionTotals struct {
	Appointments         int     `json:"appointments"`
	Revenue              float64 `json:"revenue"`
	Commission           float64 `json:"commission"`
	ExpectedAppointments int     `json:"expectedAppointments"`
	ExpectedRevenue      float64 `json:"expectedRevenue"`
	ExpectedCommission   float64 `json:"expectedCommission"`
}

type commissionReport struct {
	Currency string           `json:"currency"`
	From     string           `json:"from"`
	To       string           `json:"to"`    // inclusive
	Scope    string           `json:"scope"` // "all" (owner/admin) or "self" (staff: only their own row)
	Items    []commissionRow  `json:"items"`
	Totals   commissionTotals `json:"totals"`
}

// parseReportRange reads ?from=&to= (inclusive, company time zone). Default: the current month.
func parseReportRange(r *http.Request, now time.Time) (from, to time.Time, err error) {
	loc := now.Location()
	q := r.URL.Query()
	fromStr, toStr := strings.TrimSpace(q.Get("from")), strings.TrimSpace(q.Get("to"))
	if fromStr == "" && toStr == "" {
		from = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc)
		return from, from.AddDate(0, 1, -1), nil
	}
	from, errA := time.ParseInLocation(dateLayout, fromStr, loc)
	to, errB := time.ParseInLocation(dateLayout, toStr, loc)
	if errA != nil || errB != nil || to.Before(from) || to.Sub(from) > maxReportDays*24*time.Hour {
		return from, to, errCommissionInvalidRange
	}
	return from, to, nil
}

// handleCommissionReport: GET /reports/commissions?from=&to=, on plans with staff reports.
// Owner/admin see everyone; staff see only themselves ("my earnings").
func (s *Server) handleCommissionReport(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	ctx := r.Context()
	ok, err := s.hasFeature(ctx, claims.CompanyID, featureStaffReports)
	if err != nil {
		s.logger.Error("commission report: plan", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	if !ok {
		writeError(w, http.StatusForbidden, errPlanFeatureUnavailable)
		return
	}

	report := commissionReport{Items: []commissionRow{}, Scope: "all"}
	var onlyUser *string // nil = everyone
	if !isManager(claims.Role) {
		report.Scope = "self"
		onlyUser = &claims.Subject
	}
	err = database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		company, err := loadCompanyFinance(ctx, tx, claims.CompanyID)
		if err != nil {
			return err
		}
		report.Currency = company.currency
		from, to, err := parseReportRange(r, time.Now().In(company.loc))
		if err != nil {
			return newHTTPError(http.StatusBadRequest, asAPIError(err))
		}
		report.From, report.To = from.Format(dateLayout), to.Format(dateLayout)

		// active members always show up; removed ones only if they had appointments in the period.
		// Expected = scheduled/confirmed at the current rate (the real value is fixed when completed).
		rows, err := tx.Query(ctx, `
			WITH agg AS (
				SELECT staff_user_id,
				       count(*) FILTER (WHERE status = 'COMPLETED')::int AS n,
				       COALESCE(sum(price_cents) FILTER (WHERE status = 'COMPLETED'), 0) AS revenue,
				       COALESCE(sum(commission_cents) FILTER (WHERE status = 'COMPLETED'), 0) AS commission,
				       count(*) FILTER (WHERE status IN ('SCHEDULED', 'CONFIRMED'))::int AS expected_n,
				       COALESCE(sum(price_cents) FILTER (WHERE status IN ('SCHEDULED', 'CONFIRMED')), 0) AS expected_revenue
				FROM appointments
				WHERE staff_user_id IS NOT NULL AND starts_at >= $1 AND starts_at < $2
				  AND status IN ('COMPLETED', 'SCHEDULED', 'CONFIRMED')
				GROUP BY staff_user_id
			)
			SELECT u.id, u.name, m.role::text, m.removed_at IS NULL, m.commission_bps,
			       COALESCE(agg.n, 0), COALESCE(agg.revenue, 0), COALESCE(agg.commission, 0),
			       COALESCE(agg.expected_n, 0), COALESCE(agg.expected_revenue, 0),
			       round(COALESCE(agg.expected_revenue, 0) * m.commission_bps / 10000.0)::bigint
			FROM memberships m
			JOIN users u ON u.id = m.user_id
			LEFT JOIN agg ON agg.staff_user_id = m.user_id
			WHERE m.company_id = $3
			  AND (m.removed_at IS NULL OR agg.n > 0 OR agg.expected_n > 0)
			  AND ($4::uuid IS NULL OR m.user_id = $4)
			ORDER BY COALESCE(agg.commission, 0) DESC, COALESCE(agg.revenue, 0) DESC, u.name, u.id`,
			from, to.AddDate(0, 0, 1), claims.CompanyID, onlyUser)
		if err != nil {
			return err
		}
		var row commissionRow
		var bps int
		var revenue, commission, expectedRevenue, expectedCommission int64
		var t struct{ revenue, commission, expectedRevenue, expectedCommission int64 }
		_, err = pgx.ForEachRow(rows, []any{&row.StaffID, &row.Name, &row.Role, &row.Active, &bps,
			&row.Appointments, &revenue, &commission, &row.ExpectedAppointments, &expectedRevenue, &expectedCommission}, func() error {
			row.Percent = bpsToPercent(bps)
			row.Revenue = centsToAmount(revenue)
			row.Commission = centsToAmount(commission)
			row.ExpectedRevenue = centsToAmount(expectedRevenue)
			row.ExpectedCommission = centsToAmount(expectedCommission)
			report.Items = append(report.Items, row)
			report.Totals.Appointments += row.Appointments
			report.Totals.ExpectedAppointments += row.ExpectedAppointments
			t.revenue += revenue
			t.commission += commission
			t.expectedRevenue += expectedRevenue
			t.expectedCommission += expectedCommission
			return nil
		})
		report.Totals.Revenue = centsToAmount(t.revenue)
		report.Totals.Commission = centsToAmount(t.commission)
		report.Totals.ExpectedRevenue = centsToAmount(t.expectedRevenue)
		report.Totals.ExpectedCommission = centsToAmount(t.expectedCommission)
		return err
	})
	if writeHTTPError(w, err) {
		return
	}
	if err != nil {
		s.logger.Error("commission report", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, report)
}
