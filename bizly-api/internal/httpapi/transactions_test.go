package httpapi

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTransactionInputNormalize(t *testing.T) {
	in := transactionInput{Type: " income ", Category: "", Description: "  Shampoo  ", Date: " 2026-11-30 "}
	in.normalize()
	if in.Type != "INCOME" || in.Category != "OTHER" || in.Description != "Shampoo" || in.Date != "2026-11-30" {
		t.Errorf("unexpected normalize result: %+v", in)
	}
}

func TestTransactionInputValidate(t *testing.T) {
	ok := transactionInput{Type: "EXPENSE", Category: "RENT", Description: "Rent", Amount: 1500, Date: "2026-11-30"}

	tests := []struct {
		name   string
		change func(*transactionInput)
		want   error
	}{
		{"valid", func(*transactionInput) {}, nil},
		{"income category", func(in *transactionInput) { in.Type, in.Category = "INCOME", "PRODUCTS" }, nil},
		{"unknown type", func(in *transactionInput) { in.Type = "TRANSFER" }, errTransactionInvalidType},
		{"category of the other type", func(in *transactionInput) { in.Category = "PRODUCTS" }, errTransactionInvalidCategory},
		{"no description", func(in *transactionInput) { in.Description = "" }, errTransactionDescriptionRequired},
		{"200 chars", func(in *transactionInput) { in.Description = strings.Repeat("é", 200) }, nil},
		{"201 chars", func(in *transactionInput) { in.Description = strings.Repeat("é", 201) }, errTransactionDescriptionTooLong},
		{"zero", func(in *transactionInput) { in.Amount = 0 }, errTransactionInvalidAmount},
		{"negative", func(in *transactionInput) { in.Amount = -10 }, errTransactionInvalidAmount},
		{"rounds to zero cents", func(in *transactionInput) { in.Amount = 0.004 }, errTransactionInvalidAmount},
		{"one cent", func(in *transactionInput) { in.Amount = 0.01 }, nil},
		{"max", func(in *transactionInput) { in.Amount = maxTransactionAmount }, nil},
		{"over max", func(in *transactionInput) { in.Amount = maxTransactionAmount + 0.01 }, errTransactionInvalidAmount},
		{"bad date", func(in *transactionInput) { in.Date = "30/11/2026" }, errTransactionInvalidDate},
		{"no date", func(in *transactionInput) { in.Date = "" }, errTransactionInvalidDate},
		{"typo year", func(in *transactionInput) { in.Date = "0202-11-30" }, errTransactionInvalidDate},
		{"impossible day", func(in *transactionInput) { in.Date = "2026-02-30" }, errTransactionInvalidDate},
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

func TestParseTransactionFilter(t *testing.T) {
	tests := []struct {
		url     string
		want    transactionFilter
		wantErr error
	}{
		{"/t", transactionFilter{}, nil},
		{"/t?type=expense", transactionFilter{Type: "EXPENSE"}, nil},
		{"/t?from=2026-11-01&to=2026-11-30", transactionFilter{From: "2026-11-01", To: "2026-11-30"}, nil},
		{"/t?from=2026-11-01&to=2026-11-01", transactionFilter{From: "2026-11-01", To: "2026-11-01"}, nil},
		{"/t?type=TRANSFER", transactionFilter{}, errTransactionInvalidType},
		{"/t?from=abc", transactionFilter{}, errTransactionInvalidRange},
		{"/t?from=2026-11-30&to=2026-11-01", transactionFilter{}, errTransactionInvalidRange},
	}
	for _, tt := range tests {
		t.Run(tt.url, func(t *testing.T) {
			got, err := parseTransactionFilter(httptest.NewRequest("GET", tt.url, nil))
			if err != tt.wantErr {
				t.Fatalf("err = %v, want %v", err, tt.wantErr)
			}
			if err == nil && got != tt.want {
				t.Errorf("got %+v, want %+v", got, tt.want)
			}
		})
	}
}
