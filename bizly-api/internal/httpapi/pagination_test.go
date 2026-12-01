package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestParsePagination(t *testing.T) {
	tests := []struct {
		url       string
		wantPage  int
		wantLimit int
	}{
		{"/clients", 1, 20},
		{"/clients?limit=0", 1, 20},
		{"/clients?limit=500", 1, 100},
		{"/clients?page=2", 2, 20},
		{"/clients?page=3&limit=500", 3, 100},
		{"/clients?page=-1&limit=-500000000", 1, 20},
		{"/clients?page=abc&limit=abcde", 1, 20},
		{"/clients?page=DROP%20SCHEMA%20public%20CASCADE%20", 1, 20},
		{"/clients?page=99999999999999999999&limit=99999999999999999999", 1, 20},
		{"/clients?page=1.5&limit=10.9", 1, 20},
		{"/clients?page=%202%20&limit=%2050%20", 1, 20},
		{"/clients?page=&limit=", 1, 20},
		{"/clients?page=+2&limit=007", 1, 7},
		{"/clients?page=2&page=999&limit=15&limit=500", 2, 15},
		{"/clients?limit=99", 1, 99},
		{"/clients?limit=100", 1, 100},
		{"/clients?limit=101", 1, 100},
		{"/clients?page=1000000", 1000000, 20},
		{"/clients?page=1000001", 1000000, 20},
		{"/clients?page=9223372036854775807&limit=100", 1000000, 100},
	}

	for _, tt := range tests {
		t.Run(tt.url, func(t *testing.T) {
			r := httptest.NewRequest("GET", tt.url, nil)
			page, limit := parsePagination(r)

			if page != tt.wantPage || limit != tt.wantLimit {
				t.Errorf("got page=%d limit %d, want page=%d limit %d", page, limit, tt.wantPage, tt.wantLimit)
			}

		})
	}
}

func TestSearchPattern(t *testing.T) {
	tests := []struct {
		url  string
		want string
	}{
		{"/clients", `%%`},
		{"/clients?q=maria", `%maria%`},
		{"/clients?q=%20ana%20", `%ana%`},
		{"/clients?q=100%25", `%100\%%`},
		{"/clients?q=joao_silva", `%joao\_silva%`},
		{`/clients?q=a\b`, `%a\\b%`},
		{"/clients?q=l%C3%A2mina", `%lâmina%`},
		{"/clients?q=l%E2mina", `%lmina%`}, // Latin-1 "â" is invalid UTF-8 and is dropped
	}

	for _, tt := range tests {
		t.Run(tt.url, func(t *testing.T) {
			r := httptest.NewRequest("GET", tt.url, nil)
			pattern := searchPattern(r)

			if pattern != tt.want {
				t.Errorf("got %q, want %q", pattern, tt.want)
			}
		})
	}
}
