package httpapi

import (
	"slices"
	"strings"
	"testing"
	"time"
)

func slotTimes(slots []bookingSlot) []string {
	out := make([]string, len(slots))
	for i, s := range slots {
		out[i] = s.Time
	}
	return out
}

func TestComputeSlots(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	day := time.Date(2026, time.December, 2, 0, 0, 0, 0, sp)
	at := func(hhmm string) time.Time {
		tm, _ := time.ParseInLocation(dateLayout+" "+timeLayout, "2026-12-02 "+hhmm, sp)
		return tm
	}
	early := day.Add(-time.Hour) // no lead-time cut

	// 09:00–11:00, 30 min service every 30 min, one professional, nothing booked
	got := slotTimes(computeSlots(day, "09:00", "11:00", 30*time.Minute, 30*time.Minute, []string{"a"}, nil, early))
	if want := []string{"09:00", "09:30", "10:00", "10:30"}; !slices.Equal(got, want) {
		t.Errorf("empty day = %v, want %v", got, want)
	}

	// a 60 min service can't start at 10:30 (would end after closing)
	got = slotTimes(computeSlots(day, "09:00", "11:00", time.Hour, 30*time.Minute, []string{"a"}, nil, early))
	if want := []string{"09:00", "09:30", "10:00"}; !slices.Equal(got, want) {
		t.Errorf("60 min service = %v, want %v", got, want)
	}

	// booked 09:30–10:00: 09:00 still fits (ends 09:30, back-to-back is fine), 09:30 doesn't
	busy := map[string][]busyInterval{"a": {{at("09:30"), at("10:00")}}}
	got = slotTimes(computeSlots(day, "09:00", "11:00", 30*time.Minute, 30*time.Minute, []string{"a"}, busy, early))
	if want := []string{"09:00", "10:00", "10:30"}; !slices.Equal(got, want) {
		t.Errorf("with a booking = %v, want %v", got, want)
	}
	// a 60 min service can't start at 09:00 anymore (overlaps 09:30)
	got = slotTimes(computeSlots(day, "09:00", "11:00", time.Hour, 30*time.Minute, []string{"a"}, busy, early))
	if want := []string{"10:00"}; !slices.Equal(got, want) {
		t.Errorf("60 min with a booking = %v, want %v", got, want)
	}

	// two professionals: a time is offered if either is free, and lists who
	slots := computeSlots(day, "09:00", "10:00", 30*time.Minute, 30*time.Minute, []string{"a", "b"}, busy, early)
	if len(slots) != 2 || !slices.Equal(slots[1].staff, []string{"b"}) || !slices.Equal(slots[0].staff, []string{"a", "b"}) {
		t.Errorf("two professionals = %+v", slots)
	}

	// lead time: nothing before 10:00
	got = slotTimes(computeSlots(day, "09:00", "11:00", 30*time.Minute, 30*time.Minute, []string{"a"}, nil, at("10:00")))
	if want := []string{"10:00", "10:30"}; !slices.Equal(got, want) {
		t.Errorf("lead time = %v, want %v", got, want)
	}

	// step of 15 min
	got = slotTimes(computeSlots(day, "09:00", "10:00", 30*time.Minute, 15*time.Minute, []string{"a"}, nil, early))
	if want := []string{"09:00", "09:15", "09:30"}; !slices.Equal(got, want) {
		t.Errorf("15 min step = %v, want %v", got, want)
	}

	// nobody takes clients, or bad input: no times
	if got := computeSlots(day, "09:00", "11:00", 30*time.Minute, 30*time.Minute, nil, nil, early); len(got) != 0 {
		t.Errorf("no staff = %v", got)
	}
	if got := computeSlots(day, "nove", "11:00", 30*time.Minute, 30*time.Minute, []string{"a"}, nil, early); got != nil {
		t.Errorf("bad hours = %v", got)
	}
}

func TestRateLimiter(t *testing.T) {
	l := newRateLimiter(3, time.Minute)
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	l.now = func() time.Time { return now }

	for i := range 3 {
		if !l.allow("1.2.3.4") {
			t.Fatalf("hit %d should pass", i+1)
		}
	}
	if l.allow("1.2.3.4") {
		t.Error("4th hit in the window should be refused")
	}
	if !l.allow("5.6.7.8") {
		t.Error("another IP has its own count")
	}
	now = now.Add(61 * time.Second)
	if !l.allow("1.2.3.4") {
		t.Error("after the window it passes again")
	}
}

func TestPublicBookingInputValidate(t *testing.T) {
	ok := publicBookingInput{Name: "Ana Souza", Phone: "(11) 98765-4321"}
	tests := []struct {
		name   string
		change func(*publicBookingInput)
		want   error
	}{
		{"phone only", func(*publicBookingInput) {}, nil},
		{"email only", func(in *publicBookingInput) { in.Phone, in.Email = "", "ana@gmail.com" }, nil},
		{"international phone", func(in *publicBookingInput) { in.Phone = "+351 912 345 678" }, nil},
		{"no name", func(in *publicBookingInput) { in.Name = "" }, errBookingNameRequired},
		{"long name", func(in *publicBookingInput) { in.Name = strings.Repeat("a", 121) }, errBookingNameTooLong},
		{"no contact", func(in *publicBookingInput) { in.Phone = "" }, errBookingContactRequired},
		{"short phone", func(in *publicBookingInput) { in.Phone = "1234" }, errBookingInvalidPhone},
		{"letters as phone", func(in *publicBookingInput) { in.Phone = "meu telefone" }, errBookingInvalidPhone},
		{"bad email", func(in *publicBookingInput) { in.Email = "ana@" }, errInvalidEmail},
		{"long notes", func(in *publicBookingInput) { in.Notes = strings.Repeat("a", 501) }, errAppointmentNotesTooLong},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := ok
			tt.change(&in)
			in.normalize()
			if got := in.validate(); got != tt.want {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}

	in := publicBookingInput{Name: "  Ana   Souza ", Email: " Ana@Gmail.COM "}
	in.normalize()
	if in.Name != "Ana Souza" || in.Email != "ana@gmail.com" {
		t.Errorf("normalize = %+v", in)
	}
}
