package httpapi

import (
	"errors"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAsAPIError(t *testing.T) {
	if got := asAPIError(errClientNameRequired); got != errClientNameRequired {
		t.Errorf("apiError should pass through, got %+v", got)
	}
	if got := asAPIError(fmt.Errorf("wrapped: %w", errInvalidEmail)); got != errInvalidEmail {
		t.Errorf("wrapped apiError should be unwrapped, got %+v", got)
	}
	// internal details must never reach the client
	if got := asAPIError(errors.New("pq: connection refused")); got != errInternal {
		t.Errorf("plain error should become errInternal, got %+v", got)
	}
}

func TestWriteErrorBody(t *testing.T) {
	w := httptest.NewRecorder()
	writeError(w, 400, errClientEmailTaken)

	body := w.Body.String()
	if w.Code != 400 || !strings.Contains(body, `"code":"client.email_taken"`) || !strings.Contains(body, `"detail":"A client with this email already exists"`) {
		t.Errorf("unexpected response %d %s", w.Code, body)
	}
}

func TestNormalizeLocale(t *testing.T) {
	tests := map[string]string{"en": "en", "pt-BR": "pt-BR", "": "en", "pt": "en", "pt-br": "en", "de": "en"}
	for in, want := range tests {
		if got := normalizeLocale(in); got != want {
			t.Errorf("normalizeLocale(%q) = %q, want %q", in, got, want)
		}
	}
}
