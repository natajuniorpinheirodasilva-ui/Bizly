package httpapi

import (
	"strings"
	"testing"
)

func TestServiceInputValidate(t *testing.T) {
	ok := serviceInput{Name: "Corte", Duration: 30, Price: 49.9}

	tests := []struct {
		name string
		edit func(*serviceInput)
		want error
	}{
		{"valid", func(*serviceInput) {}, nil},
		{"free service", func(in *serviceInput) { in.Price = 0 }, nil},
		{"empty name", func(in *serviceInput) { in.Name = "" }, errServiceNameRequired},
		{"name 120 runes", func(in *serviceInput) { in.Name = strings.Repeat("é", 120) }, nil},
		{"name 121 runes", func(in *serviceInput) { in.Name = strings.Repeat("é", 121) }, errServiceNameTooLong},
		{"description 501", func(in *serviceInput) { in.Description = strings.Repeat("a", 501) }, errServiceDescriptionTooLong},
		{"duration 4", func(in *serviceInput) { in.Duration = 4 }, errServiceInvalidDuration},
		{"duration 5", func(in *serviceInput) { in.Duration = 5 }, nil},
		{"duration 480", func(in *serviceInput) { in.Duration = 480 }, nil},
		{"duration 481", func(in *serviceInput) { in.Duration = 481 }, errServiceInvalidDuration},
		{"negative price", func(in *serviceInput) { in.Price = -0.01 }, errServiceInvalidPrice},
		{"huge price", func(in *serviceInput) { in.Price = 1_000_000.01 }, errServiceInvalidPrice},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := ok
			tt.edit(&in)
			if got := in.validate(); got != tt.want {
				t.Errorf("validate() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestAmountToCents(t *testing.T) {
	// floats like 0.1+0.2 are not exact; rounding keeps cents right
	tests := map[float64]int64{0: 0, 49.9: 4990, 49.99: 4999, 0.1 + 0.2: 30, 19.995: 2000, 1_000_000: 100_000_000}
	for in, want := range tests {
		if got := amountToCents(in); got != want {
			t.Errorf("amountToCents(%v) = %d, want %d", in, got, want)
		}
	}
	if got := centsToAmount(4990); got != 49.9 {
		t.Errorf("centsToAmount(4990) = %v", got)
	}
}
