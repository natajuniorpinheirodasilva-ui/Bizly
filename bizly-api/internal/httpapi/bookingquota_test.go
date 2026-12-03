package httpapi

import "testing"

func TestBookingQuotaFor(t *testing.T) {
	tests := []struct {
		plan, status string
		want         bookingQuota
	}{
		{"BUSINESS", "TRIALING", trialBookingQuota}, // the trial runs on Business but gets the trial quota
		{"SOLO", "ACTIVE", bookingQuota{monthly: 200}},
		{"TEAM", "ACTIVE", bookingQuota{monthly: 1000}},
		{"BUSINESS", "ACTIVE", bookingQuota{monthly: 5000, unlimited: true}},
		{"TEAM", "PAST_DUE", bookingQuota{monthly: 1000}},
		{"GOLD", "ACTIVE", bookingQuota{monthly: 200}}, // unknown plan: the smallest
		{"", "", bookingQuota{monthly: 200}},
	}
	for _, tt := range tests {
		if got := bookingQuotaFor(tt.plan, tt.status); got != tt.want {
			t.Errorf("bookingQuotaFor(%q, %q) = %+v, want %+v", tt.plan, tt.status, got, tt.want)
		}
	}
	if trialBookingQuota.monthly != 300 {
		t.Errorf("trial quota = %d, want 300", trialBookingQuota.monthly)
	}
}

func TestNewBookingUsage(t *testing.T) {
	solo := bookingQuota{monthly: 200}

	u := newBookingUsage("2026-12", 150, solo, false, false, "BRL")
	if !u.Accepting || u.Extra != 0 || u.ExtraCost != 0 || u.OveragePrice != 0.15 {
		t.Errorf("under the quota = %+v", u)
	}

	u = newBookingUsage("2026-12", 200, solo, false, false, "BRL")
	if u.Accepting {
		t.Error("at the quota without pay as you go: stop")
	}

	u = newBookingUsage("2026-12", 230, solo, false, true, "EUR")
	if !u.Accepting || u.Extra != 30 || u.ExtraCost != 4.5 || u.Currency != "EUR" {
		t.Errorf("pay as you go: 30 extra * 0.15 = 4.50 EUR, got %+v", u)
	}

	// the trial can't use pay as you go, even if the flag was left on
	quota := trialBookingQuota.monthly
	u = newBookingUsage("2026-12", quota, trialBookingQuota, true, true, "BRL")
	if u.Accepting || u.OverageEnabled {
		t.Errorf("trial at its quota must stop, got %+v", u)
	}
	if u = newBookingUsage("2026-12", quota-1, trialBookingQuota, true, false, "BRL"); !u.Accepting {
		t.Error("trial just under its quota still takes bookings")
	}
}
