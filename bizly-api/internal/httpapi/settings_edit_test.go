package httpapi

import (
	"strings"
	"testing"
)

func TestCompanyInputValidate(t *testing.T) {
	ok := companyInput{Name: "Barbearia do Zé", Currency: "BRL", Timezone: "America/Sao_Paulo", DefaultDuration: 30}

	tests := []struct {
		name   string
		change func(*companyInput)
		want   error
	}{
		{"valid", func(*companyInput) {}, nil},
		{"all optional fields", func(in *companyInput) {
			in.Email, in.Phone, in.Address, in.Website, in.TaxID = "contato@barbearia.com", "(11) 99999-0000", "Rua A, 1", "https://barbearia.com", "00.000.000/0001-00"
		}, nil},
		{"no name", func(in *companyInput) { in.Name = "" }, errCompanyNameRequired},
		{"name 121 chars", func(in *companyInput) { in.Name = strings.Repeat("é", 121) }, errCompanyNameTooLong},
		{"bad email", func(in *companyInput) { in.Email = "contato@" }, errInvalidEmail},
		{"long phone", func(in *companyInput) { in.Phone = strings.Repeat("9", 31) }, errCompanyFieldTooLong},
		{"long address", func(in *companyInput) { in.Address = strings.Repeat("a", 201) }, errCompanyFieldTooLong},
		{"unknown currency", func(in *companyInput) { in.Currency = "JPY" }, errInvalidCurrency},
		{"made-up time zone", func(in *companyInput) { in.Timezone = "Mars/Olympus" }, errCompanyInvalidTimezone},
		{"server's local zone", func(in *companyInput) { in.Timezone = "Local" }, errCompanyInvalidTimezone},
		{"empty time zone", func(in *companyInput) { in.Timezone = "" }, errCompanyInvalidTimezone},
		{"UTC", func(in *companyInput) { in.Timezone = "UTC" }, nil},
		{"Lisbon", func(in *companyInput) { in.Timezone = "Europe/Lisbon" }, nil},
		{"duration 4", func(in *companyInput) { in.DefaultDuration = 4 }, errCompanyInvalidDuration},
		{"duration 481", func(in *companyInput) { in.DefaultDuration = 481 }, errCompanyInvalidDuration},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			in := ok
			tt.change(&in)
			if got := in.validate(); got != tt.want {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}

func TestCompanyInputNormalize(t *testing.T) {
	in := companyInput{Name: "  Zé  ", Email: " Contato@Barbearia.COM ", Currency: " brl ", Timezone: " UTC "}
	in.normalize()
	if in.Name != "Zé" || in.Email != "contato@barbearia.com" || in.Currency != "BRL" || in.Timezone != "UTC" {
		t.Errorf("unexpected normalize result: %+v", in)
	}
}
