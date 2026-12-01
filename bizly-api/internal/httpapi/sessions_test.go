package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestClientIP(t *testing.T) {
	tests := []struct {
		name, remote, forwarded, want string
	}{
		{"direct client", "203.0.113.7:51000", "", "203.0.113.7"},
		// a client talking straight to the API can't pretend to be someone else
		{"forged header from outside", "203.0.113.7:51000", "1.2.3.4", "203.0.113.7"},
		// through our frontend on this machine: the entry the proxy added (the last one) is the client
		{"through the local proxy", "127.0.0.1:40000", "198.51.100.9", "198.51.100.9"},
		{"client forged an earlier entry", "127.0.0.1:40000", "1.2.3.4, 198.51.100.9", "198.51.100.9"},
		{"IPv6 loopback proxy", "[::1]:40000", "198.51.100.9", "198.51.100.9"},
		{"local call without proxy", "127.0.0.1:40000", "", "127.0.0.1"},
		{"garbage in the header", "127.0.0.1:40000", "not-an-ip", "127.0.0.1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest("GET", "/", nil)
			r.RemoteAddr = tt.remote
			if tt.forwarded != "" {
				r.Header.Set("X-Forwarded-For", tt.forwarded)
			}
			if got := clientIP(r); got != tt.want {
				t.Errorf("clientIP = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestRequestToken(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	if requestToken(r) != "" {
		t.Error("no credentials: empty")
	}
	r.Header.Set("Authorization", "Bearer from-header")
	if requestToken(r) != "from-header" {
		t.Error("Authorization header should work (scripts, other clients)")
	}
	r.AddCookie(&http.Cookie{Name: sessionCookie, Value: "from-cookie"})
	if requestToken(r) != "from-cookie" {
		t.Error("the browser's cookie wins")
	}
	r2 := httptest.NewRequest("GET", "/", nil)
	r2.Header.Set("Authorization", "Basic abc")
	if got := requestToken(r2); got != "" {
		t.Errorf("only Bearer tokens count, got %q", got)
	}
}
