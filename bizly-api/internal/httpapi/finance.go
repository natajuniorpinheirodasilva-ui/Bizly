package httpapi

import (
	"cmp"
	"context"
	"net/http"
	"slices"
	"strconv"
	"time"

	"bizly-api/internal/database"

	"github.com/jackc/pgx/v5"
)

// Money rules, shared by the dashboard and the analytics:
//   revenue  = completed appointments (price at booking) + INCOME entries
//   expenses = EXPENSE entries + commissions of completed appointments (commissions.go)
//   profit   = revenue - expenses
// Appointments count on the day they happen, in the company's time zone.
// Scheduled and confirmed appointments are "expected" revenue, never revenue.

var analyticsPeriods = map[int]bool{3: true, 6: true, 12: true}

// companyFinance is what both endpoints need from the company row (companies has no RLS).
type companyFinance struct {
	currency string
	loc      *time.Location
}

func loadCompanyFinance(ctx context.Context, tx pgx.Tx, companyID string) (companyFinance, error) {
	var c companyFinance
	var tz string
	if err := tx.QueryRow(ctx, "SELECT currency, timezone FROM companies WHERE id = $1", companyID).Scan(&c.currency, &tz); err != nil {
		return c, err
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		loc = time.UTC
	}
	c.loc = loc
	return c, nil
}

// monthRange returns the keys ("2026-06") of the last `months` months up to now's month, oldest first,
// and the period [start, end) in now's location.
func monthRange(now time.Time, months int) (keys []string, start, end time.Time) {
	first := time.Date(now.Year(), now.Month()-time.Month(months-1), 1, 0, 0, 0, 0, now.Location())
	for i := range months {
		keys = append(keys, first.AddDate(0, i, 0).Format("2006-01"))
	}
	return keys, first, first.AddDate(0, months, 0)
}

// moneyTotals are cents; the responses convert them to currency units.
// expenses doesn't include commissions; summary() adds them.
type moneyTotals struct {
	revenue, expenses, commissions int64
}

type moneySummary struct {
	Revenue     float64 `json:"revenue"`
	Expenses    float64 `json:"expenses"`    // entries + commissions
	Commissions float64 `json:"commissions"` // part of expenses
	Profit      float64 `json:"profit"`
}

func (m moneyTotals) summary() moneySummary {
	return moneySummary{
		Revenue:     centsToAmount(m.revenue),
		Expenses:    centsToAmount(m.expenses + m.commissions),
		Commissions: centsToAmount(m.commissions),
		Profit:      centsToAmount(m.revenue - m.expenses - m.commissions),
	}
}

// sumMoney adds up revenue, expenses and commissions of [start, end). Entries have a date, appointments
// a time, so both bounds must be midnights in the company's time zone.
func sumMoney(ctx context.Context, tx pgx.Tx, start, end time.Time) (moneyTotals, error) {
	var m moneyTotals
	var income int64
	err := tx.QueryRow(ctx, `
		SELECT
			(SELECT COALESCE(sum(price_cents), 0) FROM appointments
			 WHERE status = 'COMPLETED' AND starts_at >= $1 AND starts_at < $2),
			(SELECT COALESCE(sum(commission_cents), 0) FROM appointments
			 WHERE status = 'COMPLETED' AND starts_at >= $1 AND starts_at < $2),
			(SELECT COALESCE(sum(amount_cents) FILTER (WHERE type = 'INCOME'), 0)
			 FROM transactions WHERE occurred_on >= $3::date AND occurred_on < $4::date),
			(SELECT COALESCE(sum(amount_cents) FILTER (WHERE type = 'EXPENSE'), 0)
			 FROM transactions WHERE occurred_on >= $3::date AND occurred_on < $4::date)`,
		start, end, start.Format(dateLayout), end.Format(dateLayout)).
		Scan(&m.revenue, &m.commissions, &income, &m.expenses)
	m.revenue += income
	return m, err
}

type dashboardStats struct {
	Clients           int    `json:"clients"`
	AppointmentsToday int    `json:"appointmentsToday"`
	Currency          string `json:"currency"`
	Today             string `json:"today"` // YYYY-MM-DD in the company's time zone
	Now               string `json:"now"`   // HH:MM in the company's time zone
	// nil for STAFF: they don't see the business's money
	Finance *dashboardFinance `json:"finance"`
	// first steps of a new account; nil for STAFF
	Setup *dashboardSetup `json:"setup,omitempty"`
}

type dashboardSetup struct {
	Services    bool `json:"services"`    // a service of their own (not the automatic "general appointment")
	Team        bool `json:"team"`        // someone else joined or was invited
	Booking     bool `json:"booking"`     // the online booking link is on
	Appointment bool `json:"appointment"` // at least one appointment
}

type dashboardFinance struct {
	Today moneySummary `json:"today"`
	Month moneySummary `json:"month"`
	// scheduled or confirmed for the rest of today (not over yet)
	ExpectedToday float64 `json:"expectedToday"`
	// today's appointments already over but still scheduled/confirmed: someone has to mark them
	// completed, no-show or cancelled ("awaiting a decision")
	AwaitingToday      float64 `json:"awaitingToday"`
	AwaitingTodayCount int     `json:"awaitingTodayCount"`
}

// handleDashboardStats: counts for everyone, money only for OWNER and ADMIN.
func (s *Server) handleDashboardStats(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}

	ctx := r.Context()
	var stats dashboardStats
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		company, err := loadCompanyFinance(ctx, tx, claims.CompanyID)
		if err != nil {
			return err
		}
		stats.Currency = company.currency

		now := time.Now().In(company.loc)
		today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, company.loc)
		tomorrow := today.AddDate(0, 0, 1)
		stats.Today, stats.Now = now.Format(dateLayout), now.Format(timeLayout)

		var expectedToday, awaitingToday int64
		var awaitingCount int
		err = tx.QueryRow(ctx, `
			SELECT
				(SELECT count(*) FROM customers),
				count(*) FILTER (WHERE status NOT IN ('CANCELLED', 'NO_SHOW')),
				COALESCE(sum(price_cents) FILTER (WHERE status IN ('SCHEDULED', 'CONFIRMED') AND ends_at > $3), 0),
				COALESCE(sum(price_cents) FILTER (WHERE status IN ('SCHEDULED', 'CONFIRMED') AND ends_at <= $3), 0),
				count(*) FILTER (WHERE status IN ('SCHEDULED', 'CONFIRMED') AND ends_at <= $3)
			FROM appointments
			WHERE starts_at >= $1 AND starts_at < $2`, today, tomorrow, now).
			Scan(&stats.Clients, &stats.AppointmentsToday, &expectedToday, &awaitingToday, &awaitingCount)
		if err != nil || !isManager(claims.Role) {
			return err
		}

		// memberships, invitations and companies have no RLS: filtered by the company id
		var setup dashboardSetup
		err = tx.QueryRow(ctx, `
			SELECT
				EXISTS (SELECT 1 FROM services WHERE is_active AND name NOT IN ('Atendimento geral', 'General appointment')),
				EXISTS (SELECT 1 FROM memberships WHERE company_id = $1 AND user_id <> $2)
					OR EXISTS (SELECT 1 FROM invitations WHERE company_id = $1),
				(SELECT booking_enabled FROM companies WHERE id = $1),
				EXISTS (SELECT 1 FROM appointments)`, claims.CompanyID, claims.Subject).
			Scan(&setup.Services, &setup.Team, &setup.Booking, &setup.Appointment)
		if err != nil {
			return err
		}
		stats.Setup = &setup

		day, err := sumMoney(ctx, tx, today, tomorrow)
		if err != nil {
			return err
		}
		monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, company.loc)
		month, err := sumMoney(ctx, tx, monthStart, monthStart.AddDate(0, 1, 0))
		if err != nil {
			return err
		}
		stats.Finance = &dashboardFinance{Today: day.summary(), Month: month.summary(), ExpectedToday: centsToAmount(expectedToday),
			AwaitingToday: centsToAmount(awaitingToday), AwaitingTodayCount: awaitingCount}
		return nil
	})
	if err != nil {
		s.logger.Error("dashboard stats", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

// Analytics response; names match what the reports page already reads.
type analyticsResponse struct {
	Currency           string           `json:"currency"`
	Months             int              `json:"months"`
	Totals             analyticsTotals  `json:"totals"`
	Monthly            []monthlyStat    `json:"monthly"`
	PeakHours          []peakCell       `json:"peakHours"`
	ByService          []serviceStat    `json:"byService"`
	ExpensesByCategory []categoryAmount `json:"expensesByCategory"`
}

type analyticsTotals struct {
	Revenue            float64 `json:"revenue"`
	Expenses           float64 `json:"expenses"`    // entries + commissions
	Commissions        float64 `json:"commissions"` // part of expenses
	Profit             float64 `json:"profit"`
	AppointmentRevenue float64 `json:"appointmentRevenue"`
	ManualRevenue      float64 `json:"manualRevenue"`
	ExpectedRevenue    float64 `json:"expectedRevenue"`
	// income and expenses already registered for months after the current one
	PlannedIncome   float64 `json:"plannedIncome"`
	PlannedExpenses float64 `json:"plannedExpenses"`
	Appointments    int     `json:"appointments"`
	Cancelled       int     `json:"cancelled"`
	Clients         int     `json:"clients"`
	NewClients      int     `json:"newClients"`
	Services        int     `json:"services"`
}

type monthlyStat struct {
	Month        string  `json:"month"`
	Revenue      float64 `json:"revenue"`
	Expenses     float64 `json:"expenses"` // entries + commissions
	Commissions  float64 `json:"commissions"`
	Profit       float64 `json:"profit"`
	Appointments int     `json:"appointments"`
	NewClients   int     `json:"newClients"`
	// after the current month: only what is already registered or booked
	Future bool `json:"future"`
}

type peakCell struct {
	DayOfWeek int `json:"dayOfWeek"` // 0 = Sunday
	Hour      int `json:"hour"`
	Count     int `json:"count"`
}

type serviceStat struct {
	Name         string  `json:"name"`
	Appointments int     `json:"appointments"`
	Revenue      float64 `json:"revenue"` // completed only
}

type categoryAmount struct {
	Category string  `json:"category"`
	Amount   float64 `json:"amount"`
}

// monthAcc accumulates one month in cents before converting.
type monthAcc struct {
	appointmentRevenue, income, expenses, commissions, expected int64
	appointments, cancelled, newClients                         int
	future                                                      bool
}

// commissionsCategory is how commissions show up next to the entry categories.
const commissionsCategory = "COMMISSIONS"

// maxFutureMonths caps how far ahead the charts go to show planned entries and bookings.
const maxFutureMonths = 12

// monthsAfter returns the keys from end's month up to last's month, inclusive (nil if last is before end).
// last is a calendar date (a DATE column comes back as UTC midnight), so only its year and month count.
func monthsAfter(end, last time.Time) []string {
	last = time.Date(last.Year(), last.Month(), 1, 0, 0, 0, 0, end.Location())
	var keys []string
	for m := end; !m.After(last); m = m.AddDate(0, 1, 0) {
		keys = append(keys, m.Format("2006-01"))
	}
	return keys
}

// handleAnalytics: ?months=3|6|12 (default 6). OWNER and ADMIN only (see router).
func (s *Server) handleAnalytics(w http.ResponseWriter, r *http.Request) {
	claims := claimsFrom(r)
	if claims == nil {
		writeError(w, http.StatusUnauthorized, errNotAuthenticated)
		return
	}
	months := 6
	if v := r.URL.Query().Get("months"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || !analyticsPeriods[n] {
			writeError(w, http.StatusBadRequest, errAnalyticsInvalidPeriod)
			return
		}
		months = n
	}

	ctx := r.Context()
	resp := analyticsResponse{Months: months, PeakHours: []peakCell{}, ByService: []serviceStat{}, ExpensesByCategory: []categoryAmount{}}
	err := database.WithTenant(ctx, s.db, claims.CompanyID, func(tx pgx.Tx) error {
		company, err := loadCompanyFinance(ctx, tx, claims.CompanyID)
		if err != nil {
			return err
		}
		resp.Currency = company.currency
		tz := company.loc.String()
		keys, start, end := monthRange(time.Now().In(company.loc), months)

		acc := make(map[string]*monthAcc, len(keys))
		for _, k := range keys {
			acc[k] = &monthAcc{}
		}

		// future months: up to the last one with a planned entry or a booking (at most maxFutureMonths)
		var last *time.Time
		err = tx.QueryRow(ctx, `
			SELECT GREATEST(
				(SELECT max(occurred_on) FROM transactions WHERE occurred_on >= $1::date AND occurred_on < $2::date),
				(SELECT max((starts_at AT TIME ZONE $3)::date) FROM appointments
				 WHERE starts_at >= $4 AND starts_at < $5 AND status IN ('SCHEDULED', 'CONFIRMED')))`,
			end.Format(dateLayout), end.AddDate(0, maxFutureMonths, 0).Format(dateLayout),
			tz, end, end.AddDate(0, maxFutureMonths, 0)).Scan(&last)
		if err != nil {
			return err
		}
		rangeEnd := end // [start, rangeEnd) covers the future months too
		if last != nil {
			for _, k := range monthsAfter(end, *last) {
				keys = append(keys, k)
				acc[k] = &monthAcc{future: true}
				rangeEnd = rangeEnd.AddDate(0, 1, 0)
			}
		}

		// appointments per month
		rows, err := tx.Query(ctx, `
			SELECT to_char(starts_at AT TIME ZONE $1, 'YYYY-MM'),
			       count(*) FILTER (WHERE status NOT IN ('CANCELLED', 'NO_SHOW')),
			       count(*) FILTER (WHERE status IN ('CANCELLED', 'NO_SHOW')),
			       COALESCE(sum(price_cents) FILTER (WHERE status = 'COMPLETED'), 0),
			       COALESCE(sum(price_cents) FILTER (WHERE status IN ('SCHEDULED', 'CONFIRMED')), 0),
			       COALESCE(sum(commission_cents) FILTER (WHERE status = 'COMPLETED'), 0)
			FROM appointments
			WHERE starts_at >= $2 AND starts_at < $3
			GROUP BY 1`, tz, start, rangeEnd)
		if err != nil {
			return err
		}
		var key string
		var active, cancelled int
		var done, pending, commission int64
		_, err = pgx.ForEachRow(rows, []any{&key, &active, &cancelled, &done, &pending, &commission}, func() error {
			if m := acc[key]; m != nil {
				m.appointments += active
				m.cancelled += cancelled
				m.appointmentRevenue += done
				m.expected += pending
				m.commissions += commission
			}
			return nil
		})
		if err != nil {
			return err
		}

		// manual entries per month and expenses per category
		rows, err = tx.Query(ctx, `
			SELECT to_char(occurred_on, 'YYYY-MM'), type::text, category, sum(amount_cents)
			FROM transactions
			WHERE occurred_on >= $1::date AND occurred_on < $2::date
			GROUP BY 1, 2, 3`, start.Format(dateLayout), rangeEnd.Format(dateLayout))
		if err != nil {
			return err
		}
		var kind, category string
		var cents int64
		byCategory := map[string]int64{}
		_, err = pgx.ForEachRow(rows, []any{&key, &kind, &category, &cents}, func() error {
			m := acc[key]
			if m == nil {
				return nil
			}
			if kind == "INCOME" {
				m.income += cents
			} else {
				m.expenses += cents
				if !m.future {
					byCategory[category] += cents
				}
			}
			return nil
		})
		if err != nil {
			return err
		}

		// new clients per month
		rows, err = tx.Query(ctx, `
			SELECT to_char(created_at AT TIME ZONE $1, 'YYYY-MM'), count(*)
			FROM customers
			WHERE created_at >= $2 AND created_at < $3
			GROUP BY 1`, tz, start, end)
		if err != nil {
			return err
		}
		var n int
		_, err = pgx.ForEachRow(rows, []any{&key, &n}, func() error {
			if m := acc[key]; m != nil {
				m.newClients += n
			}
			return nil
		})
		if err != nil {
			return err
		}

		err = tx.QueryRow(ctx, "SELECT (SELECT count(*) FROM customers), (SELECT count(*) FROM services WHERE is_active)").
			Scan(&resp.Totals.Clients, &resp.Totals.Services)
		if err != nil {
			return err
		}

		// busiest days and hours, in the company's time zone
		rows, err = tx.Query(ctx, `
			SELECT extract(dow FROM starts_at AT TIME ZONE $1)::int, extract(hour FROM starts_at AT TIME ZONE $1)::int, count(*)
			FROM appointments
			WHERE starts_at >= $2 AND starts_at < $3 AND status NOT IN ('CANCELLED', 'NO_SHOW')
			GROUP BY 1, 2
			ORDER BY 1, 2`, tz, start, end)
		if err != nil {
			return err
		}
		resp.PeakHours, err = pgx.CollectRows(rows, pgx.RowToStructByPos[peakCell])
		if err != nil {
			return err
		}

		rows, err = tx.Query(ctx, `
			SELECT s.name, count(*)::int, COALESCE(sum(a.price_cents) FILTER (WHERE a.status = 'COMPLETED'), 0)
			FROM appointments a
			JOIN services s ON s.id = a.service_id
			WHERE a.starts_at >= $1 AND a.starts_at < $2 AND a.status NOT IN ('CANCELLED', 'NO_SHOW')
			GROUP BY s.id, s.name
			ORDER BY 2 DESC, s.name
			LIMIT 50`, start, end)
		if err != nil {
			return err
		}
		var name string
		var count int
		_, err = pgx.ForEachRow(rows, []any{&name, &count, &cents}, func() error {
			resp.ByService = append(resp.ByService, serviceStat{Name: name, Appointments: count, Revenue: centsToAmount(cents)})
			return nil
		})
		if err != nil {
			return err
		}

		resp.Monthly, resp.Totals = buildMonthly(keys, acc, resp.Totals)
		for _, m := range acc {
			if !m.future && m.commissions > 0 {
				byCategory[commissionsCategory] += m.commissions
			}
		}
		resp.ExpensesByCategory = sortedCategories(byCategory)
		return nil
	})
	if err != nil {
		s.logger.Error("analytics", "err", err)
		writeError(w, http.StatusInternalServerError, errInternal)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// buildMonthly turns the per-month cents into the response and fills the totals.
// Revenue, expenses, profit and counts cover the chosen period only; future months go to "planned",
// and "expected" counts every booking not completed yet, future ones included.
func buildMonthly(keys []string, acc map[string]*monthAcc, totals analyticsTotals) ([]monthlyStat, analyticsTotals) {
	monthly := make([]monthlyStat, len(keys))
	var appointmentRevenue, income, expenses, commissions, expected, plannedIncome, plannedExpenses int64
	for i, k := range keys {
		m := acc[k]
		revenue := m.appointmentRevenue + m.income
		cost := m.expenses + m.commissions
		monthly[i] = monthlyStat{
			Month:        k,
			Revenue:      centsToAmount(revenue),
			Expenses:     centsToAmount(cost),
			Commissions:  centsToAmount(m.commissions),
			Profit:       centsToAmount(revenue - cost),
			Appointments: m.appointments,
			NewClients:   m.newClients,
			Future:       m.future,
		}
		expected += m.expected
		if m.future {
			plannedIncome += m.income
			plannedExpenses += m.expenses
			continue
		}
		appointmentRevenue += m.appointmentRevenue
		income += m.income
		expenses += m.expenses
		commissions += m.commissions
		totals.Appointments += m.appointments
		totals.Cancelled += m.cancelled
		totals.NewClients += m.newClients
	}
	totals.Revenue = centsToAmount(appointmentRevenue + income)
	totals.Expenses = centsToAmount(expenses + commissions)
	totals.Commissions = centsToAmount(commissions)
	totals.Profit = centsToAmount(appointmentRevenue + income - expenses - commissions)
	totals.AppointmentRevenue = centsToAmount(appointmentRevenue)
	totals.ManualRevenue = centsToAmount(income)
	totals.ExpectedRevenue = centsToAmount(expected)
	totals.PlannedIncome = centsToAmount(plannedIncome)
	totals.PlannedExpenses = centsToAmount(plannedExpenses)
	return monthly, totals
}

// sortedCategories orders by amount, largest first (ties by name, so the order is stable).
func sortedCategories(byCategory map[string]int64) []categoryAmount {
	out := make([]categoryAmount, 0, len(byCategory))
	for c, cents := range byCategory {
		out = append(out, categoryAmount{Category: c, Amount: centsToAmount(cents)})
	}
	slices.SortFunc(out, func(a, b categoryAmount) int {
		if a.Amount != b.Amount {
			return cmp.Compare(b.Amount, a.Amount)
		}
		return cmp.Compare(a.Category, b.Category)
	})
	return out
}
