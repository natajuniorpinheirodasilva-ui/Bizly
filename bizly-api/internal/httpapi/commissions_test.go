package httpapi

import (
	"math"
	"net/http/httptest"
	"testing"
	"time"
)

func TestPercentToBps(t *testing.T) {
	tests := []struct {
		in     float64
		want   int
		wantOK bool
	}{
		{0, 0, true},
		{40, 4000, true},
		{37.5, 3750, true},
		{33.333, 3333, true},
		{0.01, 1, true},
		{100, 10000, true},
		{100.01, 0, false},
		{-1, 0, false},
		{math.NaN(), 0, false},
	}
	for _, tt := range tests {
		got, ok := percentToBps(tt.in)
		if got != tt.want || ok != tt.wantOK {
			t.Errorf("percentToBps(%v) = %d, %v; want %d, %v", tt.in, got, ok, tt.want, tt.wantOK)
		}
	}
	if bpsToPercent(3750) != 37.5 {
		t.Errorf("bpsToPercent(3750) = %v", bpsToPercent(3750))
	}
}

func TestParseReportRange(t *testing.T) {
	sp, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, time.February, 15, 10, 0, 0, 0, sp)

	tests := []struct {
		url      string
		from, to string
		wantErr  bool
	}{
		{"/r", "2026-02-01", "2026-02-28", false}, // default: the current month
		{"/r?from=2026-01-01&to=2026-01-31", "2026-01-01", "2026-01-31", false},
		{"/r?from=2026-01-10&to=2026-01-10", "2026-01-10", "2026-01-10", false},
		{"/r?from=2025-01-01&to=2026-01-01", "2025-01-01", "2026-01-01", false}, // 365 days
		{"/r?from=2024-01-01&to=2026-01-01", "", "", true},                      // more than a year
		{"/r?from=2026-01-31&to=2026-01-01", "", "", true},
		{"/r?from=2026-01-01", "", "", true},
		{"/r?from=abc&to=2026-01-01", "", "", true},
	}
	for _, tt := range tests {
		t.Run(tt.url, func(t *testing.T) {
			from, to, err := parseReportRange(httptest.NewRequest("GET", tt.url, nil), now)
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if err != nil {
				return
			}
			if from.Format(dateLayout) != tt.from || to.Format(dateLayout) != tt.to {
				t.Errorf("got %s..%s, want %s..%s", from.Format(dateLayout), to.Format(dateLayout), tt.from, tt.to)
			}
			if from.Location() != sp {
				t.Errorf("range must be in the company's time zone")
			}
		})
	}
}
