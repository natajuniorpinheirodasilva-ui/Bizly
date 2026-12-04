package httpapi

import (
	"testing"
	"time"
)

func TestValidPushEndpoint(t *testing.T) {
	ok := []string{
		"https://fcm.googleapis.com/fcm/send/abc:def",
		"https://updates.push.services.mozilla.com/wpush/v2/xyz",
		"https://wns2-bl2p.notify.windows.com/w/?token=x",
		"https://web.push.apple.com/QGx",
	}
	bad := []string{
		"http://fcm.googleapis.com/fcm/send/abc",      // not https
		"https://fcm.googleapis.com:8443/x",           // custom port
		"https://user@fcm.googleapis.com/x",           // credentials
		"https://evilfcm.googleapis.com.attacker.io/", // look-alike
		"https://notify.windows.com.evil.io/x",
		"https://127.0.0.1/x",
		"https://localhost/x",
		"https://xnotify.windows.com/x", // suffix without the dot
		"",
	}
	for _, u := range ok {
		if !validPushEndpoint(u) {
			t.Errorf("%q should be accepted", u)
		}
	}
	for _, u := range bad {
		if validPushEndpoint(u) {
			t.Errorf("%q should be refused", u)
		}
	}
}

func TestBookingPushMessage(t *testing.T) {
	b := bookingEvent{kind: eventBooking, client: "Ana", service: "Corte", staff: "Lucas",
		start: time.Date(2026, 12, 3, 10, 30, 0, 0, time.UTC)} // a Thursday
	pt := bookingPushMessage(b, "pt-BR")
	if pt.Body != "Ana · Corte\nqui, 03/12 às 10:30 com Lucas" || pt.URL != "/dashboard/schedule?date=2026-12-03" {
		t.Errorf("pt-BR = %+v", pt)
	}
	if en := bookingPushMessage(b, "fr"); en.Body != "Ana · Corte\nThu, Dec 3 at 10:30 with Lucas" {
		t.Errorf("fallback en = %+v", en)
	}
}
