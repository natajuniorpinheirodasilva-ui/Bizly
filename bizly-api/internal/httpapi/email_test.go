package httpapi

import (
	"strings"
	"testing"
)

func TestValidEmail(t *testing.T) {
	tests := []struct {
		email string
		want  bool
	}{
		{"maria@gmail.com", true},
		{"maria.silva+bizly@empresa.com.br", true},
		{"", false},
		{"maria", false},
		{"maria@", false},
		{"@gmail.com", false},
		{"maria@localhost", false},
		{"cria@ounãocria", false},
		{"josé@gmail.com", false},
		{"Maria <maria@gmail.com>", false},
		{"maria@gmail.", false},
		{strings.Repeat("a", 64) + "@" + strings.Repeat("b", 185) + ".com", true},  // 254 chars
		{strings.Repeat("a", 64) + "@" + strings.Repeat("b", 186) + ".com", false}, // 255 chars
	}

	for _, tt := range tests {
		t.Run(tt.email, func(t *testing.T) {
			if got := validEmail(tt.email); got != tt.want {
				t.Errorf("validEmail(%q) = %v, want %v", tt.email, got, tt.want)
			}
		})
	}
}
