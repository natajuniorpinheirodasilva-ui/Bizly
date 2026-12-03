package httpapi

import (
	"strings"
	"testing"
	"time"
)

func ptr[T any](v T) *T { return &v }

func TestAppointmentInputValidate(t *testing.T) {
	base := func() appointmentInput {
		in := appointmentInput{ClientName: ptr("Walk-in"), Date: "2026-12-01", Time: "10:00"}
		in.normalize()
		return in
	}

	tests := []struct {
		name string
		edit func(*appointmentInput)
		want error
	}{
		{"walk-in ok", func(*appointmentInput) {}, nil},
		{"existing client ok", func(in *appointmentInput) { in.ClientName = nil; in.CustomerID = ptr("c1") }, nil},
		{"no client", func(in *appointmentInput) { in.ClientName = nil }, errAppointmentClientRequired},
		{"name 121", func(in *appointmentInput) { in.ClientName = ptr(strings.Repeat("a", 121)) }, errAppointmentClientNameTooLong},
		{"duration 4", func(in *appointmentInput) { in.Duration = ptr(4) }, errAppointmentInvalidDuration},
		{"duration 480", func(in *appointmentInput) { in.Duration = ptr(480) }, nil},
		{"duration 481", func(in *appointmentInput) { in.Duration = ptr(481) }, errAppointmentInvalidDuration},
		{"duration 721", func(in *appointmentInput) { in.Duration = ptr(721) }, errAppointmentInvalidDuration},
		{"free", func(in *appointmentInput) { in.Price = ptr(0.0) }, nil},
		{"negative price", func(in *appointmentInput) { in.Price = ptr(-1.0) }, errAppointmentInvalidPrice},
		{"bad status", func(in *appointmentInput) { in.Status = "DONE" }, errAppointmentInvalidStatus},
		{"notes 1001", func(in *appointmentInput) { in.Notes = ptr(strings.Repeat("a", 1001)) }, errAppointmentNotesTooLong},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := base()
			tt.edit(&in)
			if got := in.validate(); got != tt.want {
				t.Errorf("validate() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestAppointmentInputNormalize(t *testing.T) {
	in := appointmentInput{ClientName: ptr("  Ana  "), ServiceID: ptr("  "), Notes: ptr(""), Date: " 2026-12-01 "}
	in.normalize()
	if in.ClientName == nil || *in.ClientName != "Ana" {
		t.Errorf("client name = %v", in.ClientName)
	}
	if in.ServiceID != nil || in.Notes != nil {
		t.Error("blank optional fields should become nil")
	}
	if in.Status != "SCHEDULED" || in.Date != "2026-12-01" {
		t.Errorf("status %q date %q", in.Status, in.Date)
	}
}

func TestValidateHours(t *testing.T) {
	h := func(day int, open, close string) businessHour { return businessHour{day, open, close} }
	tests := []struct {
		name  string
		hours []businessHour
		want  error
	}{
		{"empty week", nil, nil},
		{"normal", []businessHour{h(1, "09:00", "18:00"), h(6, "08:00", "12:00")}, nil},
		{"day 7", []businessHour{h(7, "09:00", "18:00")}, errHoursInvalidDay},
		{"duplicate", []businessHour{h(1, "09:00", "12:00"), h(1, "13:00", "18:00")}, errHoursDuplicateDay},
		{"single digit hour", []businessHour{h(1, "9:00", "18:00")}, errHoursInvalidTime},
		{"24:00", []businessHour{h(1, "09:00", "24:00")}, errHoursInvalidTime},
		{"closes before opening", []businessHour{h(1, "18:00", "09:00")}, errHoursOpenAfter},
		{"same time", []businessHour{h(1, "09:00", "09:00")}, errHoursOpenAfter},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := validateHours(tt.hours); got != tt.want {
				t.Errorf("validateHours() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestAppointmentResponseUsesCompanyTimeZone(t *testing.T) {
	saoPaulo, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal(err)
	}
	// 01:30 UTC on Dec 2 is still 22:30 on Dec 1 in São Paulo (UTC-3)
	start := time.Date(2026, 12, 2, 1, 30, 0, 0, time.UTC)
	row := appointmentRow{StartsAt: start, EndsAt: start.Add(45 * time.Minute), PriceCents: 4990, Status: "SCHEDULED"}

	got := row.response(saoPaulo)
	if got.Date != "2026-12-01" || got.Time != "22:30" || got.EndTime != "23:15" || got.Duration != 45 || got.Price != 49.9 {
		t.Errorf("unexpected response %+v", got)
	}
}
