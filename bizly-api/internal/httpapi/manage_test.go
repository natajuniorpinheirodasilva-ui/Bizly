package httpapi

import (
	"strings"
	"testing"
	"time"
)

func TestManageToken(t *testing.T) {
	s := &Server{jwtSecret: strings.Repeat("k", 40)}
	company, appointment := "0b9c3f0e-1d2a-4c5b-8e7f-102030405060", "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
	tok := s.manageToken(company, appointment)
	if len(tok) != 64 {
		t.Fatalf("token length %d", len(tok))
	}
	c, a, ok := s.parseManageToken(tok)
	if !ok || c != company || a != appointment {
		t.Fatalf("round trip = %q %q %v", c, a, ok)
	}
	// one changed character anywhere breaks it
	for i := range tok {
		b := []byte(tok)
		if b[i] == 'A' {
			b[i] = 'B'
		} else {
			b[i] = 'A'
		}
		if _, _, ok := s.parseManageToken(string(b)); ok {
			t.Fatalf("tampered token accepted (position %d)", i)
		}
	}
	other := &Server{jwtSecret: strings.Repeat("x", 40)}
	if _, _, ok := other.parseManageToken(tok); ok {
		t.Fatal("token from another secret accepted")
	}
	for _, bad := range []string{"", "abc", tok[:63], tok + "A"} {
		if _, _, ok := s.parseManageToken(bad); ok {
			t.Fatalf("%q accepted", bad)
		}
	}
	if s.manageToken("not-a-uuid", appointment) != "" {
		t.Fatal("invalid id must give no token")
	}
}

func TestBookingPushMessageKinds(t *testing.T) {
	b := bookingEvent{kind: eventReschedule, client: "Ana", service: "Corte", staff: "Lucas",
		start:    time.Date(2026, 12, 4, 11, 0, 0, 0, time.UTC),
		oldStart: time.Date(2026, 12, 3, 10, 30, 0, 0, time.UTC)}
	if m := bookingPushMessage(b, "pt-BR"); m.Title != "Cliente remarcou" || m.Body != "Ana · Corte\nqui, 03/12 às 10:30 → sex, 04/12 às 11:00 com Lucas" {
		t.Errorf("reschedule pt = %+v", m)
	}
	b.kind = eventCancel
	if m := bookingPushMessage(b, "en"); m.Title != "Client cancelled" || m.Body != "Ana · Corte\nFri, Dec 4 at 11:00 with Lucas" {
		t.Errorf("cancel en = %+v", m)
	}
}
