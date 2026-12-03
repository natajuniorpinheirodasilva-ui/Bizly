package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	trialPlanID = "TEAM" // the trial shows the Team plan (Business is for large teams)
	trialDays   = 60     // beta: 60 days while nobody pays; back to 14 with payments (TODO)
	// days a PAST_DUE company keeps full access after the period ends
	pastDueGraceDays = 7
)

const (
	accessFull     = "full"
	accessReadOnly = "read_only"
)

var errNoSubscription = errors.New("company has no subscription")

// subscriptions has no RLS (payment webhooks read it before a tenant is known),
// so every query here filters by company_id explicitly.

type subscriptionResponse struct {
	PlanID           string     `json:"plan_id"`
	PlanName         string     `json:"plan_name"`
	MaxStaff         *int       `json:"max_staff"` // null = unlimited
	Features         []string   `json:"features"`
	Status           string     `json:"status"`
	TrialEndsAt      *time.Time `json:"trial_ends_at"`
	CurrentPeriodEnd *time.Time `json:"current_period_end"`
	StaffCount       int        `json:"staff_count"`
	Access           string     `json:"access"` // "full" or "read_only"
	// how much one PDF export may cover (exportlimits.go)
	ExportLimits exportLimits `json:"export_limits"`
	ExportsToday int          `json:"exports_today"` // PDFs generated today (counts against per_day)
}

type planResponse struct {
	ID       string     `json:"id"`
	Name     string     `json:"name"`
	MaxStaff *int       `json:"max_staff"`
	Features []string   `json:"features"`
	Price    *planPrice `json:"price"` // null while prices are not defined for the currency
}

type planPrice struct {
	Currency      string  `json:"currency"`
	Base          float64 `json:"base"`
	IncludedStaff int     `json:"included_staff"`
	PerStaff      float64 `json:"per_staff"`
}

// accessFor decides what a company can do given its subscription state.
func accessFor(status string, trialEndsAt, periodEnd *time.Time, now time.Time) string {
	switch status {
	case "ACTIVE":
		return accessFull
	case "TRIALING":
		if trialEndsAt != nil && now.Before(*trialEndsAt) {
			return accessFull
		}
	case "PAST_DUE":
		if periodEnd != nil && now.Before(periodEnd.AddDate(0, 0, pastDueGraceDays)) {
			return accessFull
		}
	}
	return accessReadOnly
}

func (s *Server) loadSubscription(ctx context.Context, companyID string) (subscriptionResponse, error) {
	var sub subscriptionResponse
	err := s.db.QueryRow(ctx, `
		SELECT s.plan_id, p.name, p.max_staff, p.features, s.status, s.trial_ends_at, s.current_period_end,
		       (SELECT count(*) FROM memberships m WHERE m.company_id = s.company_id AND m.removed_at IS NULL)
		FROM subscriptions s
		JOIN plans p ON p.id = s.plan_id
		WHERE s.company_id = $1`, companyID,
	).Scan(&sub.PlanID, &sub.PlanName, &sub.MaxStaff, &sub.Features, &sub.Status,
		&sub.TrialEndsAt, &sub.CurrentPeriodEnd, &sub.StaffCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return sub, errNoSubscription
	}
	if err != nil {
		return sub, err
	}

	sub.Access = accessFor(sub.Status, sub.TrialEndsAt, sub.CurrentPeriodEnd, time.Now())
	sub.ExportLimits = exportLimitsFor(sub.PlanID, sub.Status)
	return sub, nil
}

func (s *Server) handleGetSubscription(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	sub, err := s.loadSubscription(r.Context(), claims.CompanyID)
	if errors.Is(err, errNoSubscription) {
		writeError(w, http.StatusNotFound, errSubscriptionNotFound)
		return
	}
	if err != nil {
		s.logger.Error("subscription: load", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	sub.ExportsToday = s.exports.usedToday(claims.CompanyID, s.companyLocation(r.Context(), claims.CompanyID))
	writeJSON(w, http.StatusOK, sub)
}

// handleListPlans is public so the landing page can show the catalog.
func (s *Server) handleListPlans(w http.ResponseWriter, r *http.Request) {
	currency := r.URL.Query().Get("currency")
	if currency == "" {
		currency = "USD"
	}
	if currency != "BRL" && currency != "USD" && currency != "EUR" && currency != "GBP" {
		writeError(w, http.StatusBadRequest, errInvalidCurrency)
		return
	}

	rows, err := s.db.Query(r.Context(), `
		SELECT p.id, p.name, p.max_staff, p.features,
		       pp.base_cents, pp.included_staff, pp.per_staff_cents
		FROM plans p
		LEFT JOIN plan_prices pp ON pp.plan_id = p.id AND pp.currency = $1
		WHERE p.is_active
		ORDER BY p.sort_order`, currency)
	if err != nil {
		s.logger.Error("plans: list", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	plans, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (planResponse, error) {
		var p planResponse
		var baseCents, perStaffCents *int64
		var includedStaff *int
		if err := row.Scan(&p.ID, &p.Name, &p.MaxStaff, &p.Features, &baseCents, &includedStaff, &perStaffCents); err != nil {
			return p, err
		}
		if baseCents != nil {
			p.Price = &planPrice{
				Currency:      currency,
				Base:          centsToAmount(*baseCents),
				IncludedStaff: *includedStaff,
				PerStaff:      centsToAmount(*perStaffCents),
			}
		}
		return p, nil
	})
	if err != nil {
		s.logger.Error("plans: scan", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}

	writeJSON(w, http.StatusOK, plans)
}

// requireWriteAccess blocks changes when the subscription is not active (expired trial,
// canceled, past due beyond the grace period). Reads keep working.
func (s *Server) requireWriteAccess(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		claims := claimsFrom(r)
		if claims == nil {
			writeError(w, http.StatusUnauthorized, errNotAuthenticated)
			return
		}

		sub, err := s.loadSubscription(r.Context(), claims.CompanyID)
		if err != nil && !errors.Is(err, errNoSubscription) {
			s.logger.Error("subscription: check access", "err", err)
			writeError(w, http.StatusInternalServerError, errInternal)
			return
		}
		if errors.Is(err, errNoSubscription) || sub.Access != accessFull {
			writeError(w, http.StatusPaymentRequired, errSubscriptionInactive)
			return
		}

		next(w, r)
	}
}

func centsToAmount(cents int64) float64 {
	return float64(cents) / 100
}
