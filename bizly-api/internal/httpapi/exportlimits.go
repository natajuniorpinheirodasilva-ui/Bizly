package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// Export limits. Measured cost of a PDF (BenchmarkRenderPDF): ~44 KB of memory per row, ~20 ms per
// 1,000 rows. A year of a 3-chair shop is ~7,000 rows (~300 MB), so the period, the row count and how
// many PDFs a day depend on the plan, and only a few PDFs are built at the same time.
// Most sign-ups stay on the free trial, so the trial gets the cheapest limits even though it unlocks
// every feature.

type exportLimits struct {
	MaxDays int `json:"max_days"` // longest period in one PDF
	MaxRows int `json:"max_rows"` // more rows than this are cut, with a note in the PDF
	PerDay  int `json:"per_day"`  // PDFs a company can generate per day
}

var exportLimitsByPlan = map[string]exportLimits{
	"SOLO":     {MaxDays: 31, MaxRows: 1500, PerDay: 30},
	"TEAM":     {MaxDays: 93, MaxRows: 4000, PerDay: 60},
	"BUSINESS": {MaxDays: 366, MaxRows: 8000, PerDay: 120},
}

// worst case per trial PDF: ~45 MB for ~35 ms; at most 10 a day
var trialExportLimits = exportLimits{MaxDays: 31, MaxRows: 1000, PerDay: 10}

// exportLimitsFor: the trial (active or expired) uses trialExportLimits whatever the plan; an unknown
// plan or no subscription falls back to the smallest plan.
func exportLimitsFor(planID, status string) exportLimits {
	if status == "TRIALING" {
		return trialExportLimits
	}
	if l, ok := exportLimitsByPlan[planID]; ok {
		return l
	}
	return exportLimitsByPlan["SOLO"]
}

func (s *Server) loadExportLimits(ctx context.Context, companyID string) (exportLimits, error) {
	sub, err := s.loadSubscription(ctx, companyID)
	if errors.Is(err, errNoSubscription) {
		return exportLimitsFor("", ""), nil
	}
	if err != nil {
		return exportLimits{}, err
	}
	return sub.ExportLimits, nil
}

// checkExportRange: from and to are inclusive calendar days.
func checkExportRange(from, to time.Time, limits exportLimits) *httpError {
	days := int(to.Sub(from).Hours()/24+0.5) + 1
	if days > limits.MaxDays {
		max := strconv.Itoa(limits.MaxDays)
		return &httpError{
			status: http.StatusBadRequest,
			err:    errExportRangeTooLong,
			detail: "Your plan allows up to " + max + " days per export",
			params: map[string]string{"max": max},
		}
	}
	return nil
}

// why acquire refused
const (
	exportBusy  = "busy"  // the company already has one running, or no slot freed up in time
	exportQuota = "quota" // the company used its PDFs for today
)

type dayCount struct {
	day string // YYYY-MM-DD in the company's time zone
	n   int
}

// exportGate bounds how many PDFs are built at once (a few in the whole server, one per company) and
// how many a company builds per day. It lives on the Server (shared by every request), not in a
// package variable. Counters are in memory: they reset on restart and are per server instance.
type exportGate struct {
	slots chan struct{}
	mu    sync.Mutex
	busy  map[string]bool     // company id -> building one now
	used  map[string]dayCount // company id -> PDFs started today
	wait  time.Duration       // how long to wait for a free slot
	now   func() time.Time
}

func newExportGate(slots int, wait time.Duration) *exportGate {
	return &exportGate{
		slots: make(chan struct{}, slots),
		busy:  map[string]bool{},
		used:  map[string]dayCount{},
		wait:  wait,
		now:   time.Now,
	}
}

// acquire returns a release func, or the reason it refused (exportBusy, exportQuota).
// A PDF counts against the daily quota once its build starts.
// loc: the company's time zone, so the daily quota turns over at the business's midnight.
func (g *exportGate) acquire(ctx context.Context, companyID string, perDay int, loc *time.Location) (release func(), refused string) {
	today := g.now().In(loc).Format(dateLayout)

	g.mu.Lock()
	if g.busy[companyID] {
		g.mu.Unlock()
		return nil, exportBusy
	}
	if c := g.used[companyID]; c.day == today && c.n >= perDay {
		g.mu.Unlock()
		return nil, exportQuota
	}
	g.busy[companyID] = true
	g.mu.Unlock()

	unmark := func() {
		g.mu.Lock()
		delete(g.busy, companyID)
		g.mu.Unlock()
	}

	timer := time.NewTimer(g.wait)
	defer timer.Stop()
	select {
	case g.slots <- struct{}{}:
		g.mu.Lock()
		c := g.used[companyID]
		if c.day != today {
			c = dayCount{day: today}
		}
		c.n++
		g.used[companyID] = c
		g.mu.Unlock()
		return func() { <-g.slots; unmark() }, ""
	case <-timer.C:
	case <-ctx.Done():
	}
	unmark()
	return nil, exportBusy
}

// usedToday is how many PDFs the company started today (its own day, same as the quota).
func (g *exportGate) usedToday(companyID string, loc *time.Location) int {
	today := g.now().In(loc).Format(dateLayout)
	g.mu.Lock()
	defer g.mu.Unlock()
	if c := g.used[companyID]; c.day == today {
		return c.n
	}
	return 0
}

// companyLocation is the company's time zone (companies has no RLS); UTC if it can't be read.
func (s *Server) companyLocation(ctx context.Context, companyID string) *time.Location {
	var tz string
	if err := s.db.QueryRow(ctx, "SELECT timezone FROM companies WHERE id = $1", companyID).Scan(&tz); err != nil {
		return time.UTC
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		return time.UTC
	}
	return loc
}
