package httpapi

import (
	"slices"
	"testing"
	"time"
)

func TestMonthRange(t *testing.T) {
	sp, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, time.February, 15, 23, 30, 0, 0, sp)

	keys, start, end := monthRange(now, 3)
	if want := []string{"2025-12", "2026-01", "2026-02"}; !slices.Equal(keys, want) {
		t.Errorf("keys = %v, want %v (must cross the year)", keys, want)
	}
	if want := time.Date(2025, time.December, 1, 0, 0, 0, 0, sp); !start.Equal(want) {
		t.Errorf("start = %v, want %v", start, want)
	}
	if want := time.Date(2026, time.March, 1, 0, 0, 0, 0, sp); !end.Equal(want) {
		t.Errorf("end = %v, want %v", end, want)
	}
	// the period starts at local midnight, not UTC midnight
	if start.UTC().Hour() != 3 {
		t.Errorf("start should be 03:00 UTC (midnight in São Paulo), got %v", start.UTC())
	}

	if keys, _, _ := monthRange(now, 12); len(keys) != 12 || keys[0] != "2025-03" || keys[11] != "2026-02" {
		t.Errorf("12 months = %v", keys)
	}
}

func TestMonthsAfter(t *testing.T) {
	sp, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal(err)
	}
	end := time.Date(2026, time.December, 1, 0, 0, 0, 0, sp)

	// a DATE column comes back as UTC midnight, which is still the previous day in São Paulo
	jan := time.Date(2027, time.January, 1, 0, 0, 0, 0, time.UTC)
	if got := monthsAfter(end, jan); !slices.Equal(got, []string{"2026-12", "2027-01"}) {
		t.Errorf("up to January = %v", got)
	}
	if got := monthsAfter(end, time.Date(2026, time.December, 31, 0, 0, 0, 0, time.UTC)); !slices.Equal(got, []string{"2026-12"}) {
		t.Errorf("same month = %v", got)
	}
	if got := monthsAfter(end, time.Date(2026, time.November, 30, 0, 0, 0, 0, time.UTC)); got != nil {
		t.Errorf("before end = %v", got)
	}
}

func TestBuildMonthly(t *testing.T) {
	keys := []string{"2026-10", "2026-11", "2026-12"}
	acc := map[string]*monthAcc{
		"2026-10": {appointmentRevenue: 14000, income: 2550, expenses: 5000, commissions: 4000, appointments: 4, cancelled: 3, newClients: 2, expected: 1000},
		"2026-11": {expenses: 1999, appointments: 1, expected: 3000}, // a month with a loss
		// planned: a card machine bought next month and a booking already made
		"2026-12": {expenses: 120000, income: 500, appointments: 2, expected: 6000, future: true},
	}

	monthly, totals := buildMonthly(keys, acc, analyticsTotals{})

	// commissions are a cost: they go into the month's expenses
	if monthly[0].Revenue != 165.50 || monthly[0].Expenses != 90 || monthly[0].Commissions != 40 || monthly[0].Profit != 75.50 || monthly[0].Future {
		t.Errorf("october = %+v", monthly[0])
	}
	if monthly[1].Revenue != 0 || monthly[1].Profit != -19.99 {
		t.Errorf("november = %+v", monthly[1])
	}
	if !monthly[2].Future || monthly[2].Expenses != 1200 || monthly[2].Profit != -1195 {
		t.Errorf("future month must be in the chart, flagged: %+v", monthly[2])
	}
	// the future month stays out of the period totals
	if totals.Revenue != 165.50 || totals.Expenses != 109.99 || totals.Commissions != 40 || totals.Profit != 55.51 {
		t.Errorf("money totals = %+v", totals)
	}
	if totals.AppointmentRevenue != 140 || totals.ManualRevenue != 25.50 {
		t.Errorf("revenue split = %+v", totals)
	}
	if totals.PlannedExpenses != 1200 || totals.PlannedIncome != 5 || totals.ExpectedRevenue != 100 {
		t.Errorf("planned and expected = %+v", totals)
	}
	if totals.Appointments != 5 || totals.NewClients != 2 || totals.Cancelled != 3 {
		t.Errorf("counts = %+v", totals)
	}
}

func TestSortedCategories(t *testing.T) {
	got := sortedCategories(map[string]int64{"TAXES": 500, "RENT": 150000, "OTHER": 500})
	want := []categoryAmount{{"RENT", 1500}, {"OTHER", 5}, {"TAXES", 5}}
	if !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
	if got := sortedCategories(nil); got == nil || len(got) != 0 {
		t.Errorf("empty input must give an empty list (JSON []), got %#v", got)
	}
}
