package httpapi

import (
	"context"
	"net/http/httptest"
	"testing"
	"time"
)

func TestExportLimitsFor(t *testing.T) {
	if l := exportLimitsFor("TEAM", "ACTIVE"); l.MaxDays != 93 || l.MaxRows != 4000 || l.PerDay != 60 {
		t.Errorf("TEAM = %+v", l)
	}
	if exportLimitsFor("BUSINESS", "ACTIVE").MaxDays != 366 {
		t.Error("a paying BUSINESS should allow a year")
	}
	// the trial runs on the BUSINESS plan but must cost the least
	if l := exportLimitsFor("BUSINESS", "TRIALING"); l != trialExportLimits {
		t.Errorf("trial = %+v, want %+v", l, trialExportLimits)
	}
	for plan, l := range exportLimitsByPlan {
		if trialExportLimits.MaxDays > l.MaxDays || trialExportLimits.MaxRows > l.MaxRows || trialExportLimits.PerDay > l.PerDay {
			t.Errorf("the trial allows more than %s", plan)
		}
	}
	// PAST_DUE/CANCELED keep their plan's limits (export is reading, allowed while read-only)
	if exportLimitsFor("TEAM", "CANCELED") != exportLimitsByPlan["TEAM"] {
		t.Error("canceled TEAM should keep TEAM limits")
	}
	// unknown plan or no subscription: the smallest plan
	if exportLimitsFor("", "") != exportLimitsByPlan["SOLO"] || exportLimitsFor("GOLD", "ACTIVE") != exportLimitsByPlan["SOLO"] {
		t.Error("fallback should be SOLO")
	}
	// bigger plans never allow less
	order := []string{"SOLO", "TEAM", "BUSINESS"}
	for i := 1; i < len(order); i++ {
		a, b := exportLimitsByPlan[order[i-1]], exportLimitsByPlan[order[i]]
		if b.MaxDays < a.MaxDays || b.MaxRows < a.MaxRows || b.PerDay < a.PerDay {
			t.Errorf("%s allows less than %s", order[i], order[i-1])
		}
	}
}

func TestCheckExportRange(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	day := func(s string) time.Time { d, _ := time.ParseInLocation(dateLayout, s, sp); return d }
	solo := exportLimits{MaxDays: 31, MaxRows: 1500}

	if err := checkExportRange(day("2026-01-01"), day("2026-01-31"), solo); err != nil {
		t.Errorf("31 days should pass: %v", err)
	}
	if err := checkExportRange(day("2026-01-01"), day("2026-01-01"), solo); err != nil {
		t.Errorf("one day should pass: %v", err)
	}
	err := checkExportRange(day("2026-01-01"), day("2026-02-01"), solo)
	if err == nil || err.err != errExportRangeTooLong || err.params["max"] != "31" {
		t.Errorf("32 days should fail with max=31, got %+v", err)
	}
	// a DST change in the middle must not miscount days (São Paulo had DST until 2019)
	if err := checkExportRange(day("2018-10-01"), day("2018-10-31"), solo); err != nil {
		t.Errorf("31 days across a DST change should pass: %v", err)
	}
}

func TestParseExportRange(t *testing.T) {
	limits := exportLimits{MaxDays: 31, MaxRows: 1500}
	tests := []struct {
		url     string
		ok      bool
		wantErr *apiError
	}{
		{"/x", false, nil},
		{"/x?start=2026-01-01&end=2026-01-31", true, nil},
		{"/x?start=2026-01-01&end=2026-03-01", true, &errExportRangeTooLong},
		{"/x?start=2026-01-31&end=2026-01-01", false, &errExportInvalidRange},
		{"/x?start=2026-01-01", false, &errExportInvalidRange},
		{"/x?start=ontem&end=hoje", false, &errExportInvalidRange},
	}
	for _, tt := range tests {
		t.Run(tt.url, func(t *testing.T) {
			_, _, ok, herr := parseExportRange(httptest.NewRequest("GET", tt.url, nil), time.UTC, limits)
			if tt.wantErr == nil {
				if herr != nil || ok != tt.ok {
					t.Errorf("ok=%v err=%v, want ok=%v", ok, herr, tt.ok)
				}
				return
			}
			if herr == nil || herr.err != *tt.wantErr {
				t.Errorf("err = %v, want %v", herr, tt.wantErr.Code)
			}
		})
	}
}

func TestExportGate(t *testing.T) {
	g := newExportGate(2, 50*time.Millisecond)
	ctx := context.Background()
	const perDay = 100

	releaseA, refused := g.acquire(ctx, "company-a", perDay, time.UTC)
	if refused != "" {
		t.Fatal("first export should start")
	}
	if _, refused := g.acquire(ctx, "company-a", perDay, time.UTC); refused != exportBusy {
		t.Errorf("the same company can't run two exports at once, got %q", refused)
	}
	releaseB, refused := g.acquire(ctx, "company-b", perDay, time.UTC)
	if refused != "" {
		t.Fatal("another company should get the second slot")
	}

	// both slots taken: a third company waits and gives up after the timeout
	start := time.Now()
	if _, refused := g.acquire(ctx, "company-c", perDay, time.UTC); refused != exportBusy {
		t.Error("no slot should be free")
	}
	if time.Since(start) < 40*time.Millisecond {
		t.Error("should have waited for a slot")
	}
	if g.busy["company-c"] {
		t.Error("a company that gave up must not stay marked as busy")
	}
	if g.used["company-c"].n != 0 {
		t.Error("an export that never started must not count against the quota")
	}

	// a slot frees up while waiting
	go func() { time.Sleep(10 * time.Millisecond); releaseB() }()
	releaseC, refused := g.acquire(ctx, "company-c", perDay, time.UTC)
	if refused != "" {
		t.Fatal("should get the slot released while waiting")
	}

	releaseA()
	releaseA2, refused := g.acquire(ctx, "company-a", perDay, time.UTC)
	if refused != "" {
		t.Error("company-a can export again after release")
	}
	releaseA2()
	releaseC()

	// a cancelled request stops waiting right away
	full := newExportGate(1, time.Second)
	hold, _ := full.acquire(ctx, "x", perDay, time.UTC)
	defer hold()
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	start = time.Now()
	if _, refused := full.acquire(cancelled, "y", perDay, time.UTC); refused != exportBusy || time.Since(start) > 200*time.Millisecond {
		t.Error("cancelled request should give up at once")
	}
}

func TestExportGateDailyQuota(t *testing.T) {
	g := newExportGate(2, 50*time.Millisecond)
	now := time.Date(2026, time.December, 1, 22, 0, 0, 0, time.UTC)
	g.now = func() time.Time { return now }
	ctx := context.Background()

	for i := range 3 {
		release, refused := g.acquire(ctx, "trial", 3, time.UTC)
		if refused != "" {
			t.Fatalf("export %d of 3 should start, got %q", i+1, refused)
		}
		release()
	}
	if _, refused := g.acquire(ctx, "trial", 3, time.UTC); refused != exportQuota {
		t.Errorf("4th export of the day should hit the quota, got %q", refused)
	}
	// other companies have their own count
	if release, refused := g.acquire(ctx, "other", 3, time.UTC); refused != "" {
		t.Error("another company is not affected")
	} else {
		release()
	}
	// a new day starts a new count
	now = now.Add(3 * time.Hour)
	release, refused := g.acquire(ctx, "trial", 3, time.UTC)
	if refused != "" {
		t.Fatalf("next day should be allowed, got %q", refused)
	}
	release()
	if g.used["trial"].n != 1 {
		t.Errorf("count should restart at 1, got %d", g.used["trial"].n)
	}
}

// The daily quota turns over at the company's midnight, not at UTC's (21:00 in Brasília).
func TestExportQuotaCompanyMidnight(t *testing.T) {
	sp, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Skip("no tzdata:", err)
	}
	g := newExportGate(2, 1)
	now := time.Date(2026, 12, 3, 0, 30, 0, 0, time.UTC) // 21:30 on Dec 2 in São Paulo
	g.now = func() time.Time { return now }
	ctx := context.Background()

	release, refused := g.acquire(ctx, "c", 1, sp)
	if refused != "" {
		t.Fatal("first export refused:", refused)
	}
	release()
	now = now.Add(2 * time.Hour) // 23:30 in São Paulo: same business day, past UTC midnight
	if _, refused := g.acquire(ctx, "c", 1, sp); refused != exportQuota {
		t.Errorf("same local day must still be over quota, got %q", refused)
	}
	now = now.Add(time.Hour) // 00:30 local: new day
	if release, refused := g.acquire(ctx, "c", 1, sp); refused != "" {
		t.Errorf("new local day must allow again, got %q", refused)
	} else {
		release()
	}
}
