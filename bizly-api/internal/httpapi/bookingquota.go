package httpapi

import (
	"context"
	"net/http"
	"time"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// Online booking quota. Measured cost (BenchmarkComputeSlots + latency on realistic data): ~3 ms and
// ~3 KB per booking, so the quota is a product decision (what each plan gets), not a server limit.
// Bookings past the quota stop, unless the owner of a paid plan turned on pay as you go: then each
// extra booking costs bookingOverageCents in the company's own currency (no conversion).

type bookingQuota struct {
	monthly   int  // online bookings per calendar month (company time zone)
	unlimited bool // shown as "no limit"; monthly is then only a fair-use cap against abuse
}

var bookingQuotaByPlan = map[string]bookingQuota{
	"SOLO":     {monthly: 200},
	"TEAM":     {monthly: 1000},
	"BUSINESS": {monthly: 5000, unlimited: true},
}

// the trial gets enough to try it for real; it has no card, so no pay as you go
var trialBookingQuota = bookingQuota{monthly: 300} // for the whole trial (60 days in the beta)

// 0.15 of the company's currency (BRL, USD, EUR or GBP) per booking past the quota
const bookingOverageCents = 15

// bookingQuotaFor: the trial (active or expired) uses trialBookingQuota whatever the plan; an unknown plan
// or no subscription falls back to the smallest plan.
func bookingQuotaFor(planID, status string) bookingQuota {
	if status == "TRIALING" {
		return trialBookingQuota
	}
	if q, ok := bookingQuotaByPlan[planID]; ok {
		return q
	}
	return bookingQuotaByPlan["SOLO"]
}

// bookingUsage is this month's use of the quota, for the owner's screens.
type bookingUsage struct {
	Month          string  `json:"month"` // YYYY-MM, company time zone
	Used           int     `json:"used"`
	Quota          int     `json:"quota"`
	Unlimited      bool    `json:"unlimited"`
	Trial          bool    `json:"trial"`          // no pay as you go: subscribe to get more
	OverageEnabled bool    `json:"overageEnabled"` // the owner accepted pay as you go
	OveragePrice   float64 `json:"overagePrice"`   // per extra booking, in Currency
	Currency       string  `json:"currency"`
	Extra          int     `json:"extra"`     // bookings past the quota this month (billed)
	ExtraCost      float64 `json:"extraCost"` // Extra * OveragePrice
	Accepting      bool    `json:"accepting"` // the public page takes new bookings now
}

// newBookingUsage applies the rules: under the quota, or past it with pay as you go on a paid plan.
func newBookingUsage(month string, used int, q bookingQuota, trial, overage bool, currency string) bookingUsage {
	u := bookingUsage{
		Month: month, Used: used, Quota: q.monthly, Unlimited: q.unlimited, Trial: trial,
		OverageEnabled: overage && !trial, OveragePrice: centsToAmount(bookingOverageCents), Currency: currency,
	}
	if used > q.monthly {
		u.Extra = used - q.monthly
		u.ExtraCost = centsToAmount(int64(u.Extra) * bookingOverageCents)
	}
	u.Accepting = used < q.monthly || u.OverageEnabled
	return u
}

// countOnlineBookings: online bookings created this month (cancelled ones count: they were booked;
// a client moving theirs doesn't).
// Runs inside WithTenant, so RLS limits it to the company.
func countOnlineBookings(ctx context.Context, tx pgx.Tx, companyID string, now time.Time) (month string, used int, err error) {
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
	err = tx.QueryRow(ctx, `
		SELECT count(*) FROM appointments
		WHERE company_id = $1 AND source = 'ONLINE' AND rescheduled_from IS NULL
		  AND created_at >= $2 AND created_at < $3`,
		companyID, start, start.AddDate(0, 1, 0)).Scan(&used)
	return start.Format("2006-01"), used, err
}

// loadBookingUsage reads the plan, the opt-in and this month's count.
func (s *Server) loadBookingUsage(ctx context.Context, tx pgx.Tx, companyID string) (bookingUsage, error) {
	var currency, tz string
	var overage bool
	err := tx.QueryRow(ctx, "SELECT currency, timezone, booking_overage_enabled FROM companies WHERE id = $1", companyID).
		Scan(&currency, &tz, &overage)
	if err != nil {
		return bookingUsage{}, err
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc = time.UTC
	}
	planID, status := "", ""
	var trialEnds *time.Time
	if sub, err := s.loadSubscription(ctx, companyID); err == nil {
		planID, status, trialEnds = sub.PlanID, sub.Status, sub.TrialEndsAt
	} else if err != errNoSubscription {
		return bookingUsage{}, err
	}
	month, used, err := countOnlineBookings(ctx, tx, companyID, time.Now().In(loc))
	if err != nil {
		return bookingUsage{}, err
	}
	// the trial has one quota for its whole length: it doesn't start over when the month turns
	if status == "TRIALING" && trialEnds != nil {
		err = tx.QueryRow(ctx, `
			SELECT count(*) FROM appointments
			WHERE company_id = $1 AND source = 'ONLINE' AND rescheduled_from IS NULL AND created_at >= $2`,
			companyID, trialEnds.AddDate(0, 0, -trialDays)).Scan(&used)
		if err != nil {
			return bookingUsage{}, err
		}
	}
	return newBookingUsage(month, used, bookingQuotaFor(planID, status), status == "TRIALING", overage, currency), nil
}

// checkBookingQuota refuses a public request when the company used its quota and didn't opt in to
// pay as you go. The client only sees "unavailable"; the owner sees why on the dashboard.
func (s *Server) checkBookingQuota(ctx context.Context, tx pgx.Tx, companyID string) error {
	u, err := s.loadBookingUsage(ctx, tx, companyID)
	if err != nil {
		return err
	}
	if !u.Accepting {
		return newHTTPError(http.StatusForbidden, errBookingUnavailable)
	}
	return nil
}

type overageInput struct {
	Enabled bool `json:"enabled"`
}

// handlePutBookingOverage: PUT /settings/booking/overage. The owner/admin accepts (or stops) paying per
// booking past the quota. The trial has no card, so it can't: it has to subscribe.
func (s *Server) handlePutBookingOverage(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	var in overageInput
	if err := decodeJSON(w, r, &in); err != nil {
		writeError(w, http.StatusBadRequest, errInvalidBody)
		return
	}
	ctx := r.Context()
	if in.Enabled {
		sub, err := s.loadSubscription(ctx, claims.CompanyID)
		if err != nil && err != errNoSubscription {
			s.logger.Error("booking overage: subscription", "err", err)
			writeError(w, http.StatusInternalServerError, errInternal)
			return
		}
		if err == errNoSubscription || sub.Status == "TRIALING" {
			writeError(w, http.StatusBadRequest, errBookingOverageTrial)
			return
		}
	}
	var usage bookingUsage
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		// companies has no RLS: filter by the token's company
		if _, err := tx.Exec(ctx, "UPDATE companies SET booking_overage_enabled = $1 WHERE id = $2", in.Enabled, claims.CompanyID); err != nil {
			return err
		}
		var err error
		usage, err = s.loadBookingUsage(ctx, tx, claims.CompanyID)
		return err
	})
	if err != nil {
		s.logger.Error("booking overage", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, usage)
}
