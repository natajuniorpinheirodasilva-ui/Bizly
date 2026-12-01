package httpapi

import (
	"bytes"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/go-pdf/fpdf"
	"golang.org/x/image/font/gofont/goregular"
)

func TestFormatMoney(t *testing.T) {
	tests := []struct {
		cents    int64
		currency string
		locale   string
		want     string
	}{
		{123456, "BRL", "pt-BR", "R$ 1.234,56"},
		{5, "BRL", "pt-BR", "R$ 0,05"},
		{100000000, "BRL", "pt-BR", "R$ 1.000.000,00"},
		{-1999, "BRL", "pt-BR", "-R$ 19,99"},
		{123456, "USD", "en", "$1,234.56"},
		{99900, "EUR", "en", "€999.00"},
		{12345678, "GBP", "en", "£123,456.78"},
		{100, "JPY", "en", "JPY 1.00"},
	}
	for _, tt := range tests {
		if got := formatMoney(tt.cents, tt.currency, tt.locale); got != tt.want {
			t.Errorf("formatMoney(%d, %s, %s) = %q, want %q", tt.cents, tt.currency, tt.locale, got, tt.want)
		}
	}
}

func TestFormatDate(t *testing.T) {
	d := time.Date(2026, time.March, 5, 10, 0, 0, 0, time.UTC)
	if got := formatDate(d, "pt-BR"); got != "05/03/2026" {
		t.Errorf("pt-BR: %q", got)
	}
	if got := formatDate(d, "en"); got != "Mar 5, 2026" {
		t.Errorf("en: %q", got)
	}
}

func TestPDFTexts(t *testing.T) {
	// every label exists in both languages
	for key := range pdfTexts["en"] {
		if _, ok := pdfTexts["pt-BR"][key]; !ok {
			t.Errorf("pt-BR is missing %q", key)
		}
	}
	for key := range pdfTexts["pt-BR"] {
		if _, ok := pdfTexts["en"][key]; !ok {
			t.Errorf("en is missing %q", key)
		}
	}
	if pdfText("de", "clients.title") != "Clients" || pdfText("en", "unknown.key") != "unknown.key" {
		t.Error("fallbacks broken")
	}
}

func TestPDFFilename(t *testing.T) {
	tests := map[string][]string{
		"Clientes-2026-12-01.pdf":                {"Clientes", "2026-12-01"},
		"Agendamentos-2026-12-01-2026-12-07.pdf": {"Agendamentos", "2026-12-01", "2026-12-07"},
		"Servicos-da-Semana.pdf":                 {"Serviços da Semana"}, // accents stripped, spaces become dashes
		"a-evilx.pdf":                            {`a"; evil="x`},        // quotes dropped: no way to break the header
		"report.pdf":                             {"東京"},
	}
	for want, parts := range tests {
		if got := pdfFilename(parts...); got != want {
			t.Errorf("pdfFilename(%q) = %q, want %q", parts, got, want)
		}
	}
}

func TestFitText(t *testing.T) {
	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.AddUTF8FontFromBytes(pdfFont, "", goregular.TTF)
	pdf.SetFont(pdfFont, "", 9)

	if got := fitText(pdf, "Ana", 50); got != "Ana" {
		t.Errorf("short text changed: %q", got)
	}
	long := strings.Repeat("Maximiliano ", 10)
	got := fitText(pdf, long, 30)
	if !strings.HasSuffix(got, "…") || pdf.GetStringWidth(got) > 30 {
		t.Errorf("long text not cut to fit: %q (%.1f mm)", got, pdf.GetStringWidth(got))
	}
}

func TestRenderPDF(t *testing.T) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	report := pdfReport{
		title:     "Clientes",
		subtitle:  "Barbearia do Zé · Busca: łódź",
		locale:    "pt-BR",
		columns:   []pdfColumn{{"Nome", 3, "L"}, {"Telefone", 2, "L"}, {"Valor", 1, "R"}},
		summary:   []string{"300 clientes"},
		generated: time.Date(2026, time.December, 1, 15, 4, 0, 0, sp),
	}
	// enough rows for several pages, with names from different alphabets
	names := []string{"José Conceição", "Łukasz Żółć", "Ελένη Παπαδοπούλου", "Дмитрий Иванов", "Zoë O'Brien"}
	for i := range 300 {
		report.rows = append(report.rows, []string{fmt.Sprintf("%s %d", names[i%len(names)], i), "(11) 98765-4321", "R$ 45,00"})
	}

	var buf bytes.Buffer
	if err := renderPDF(&buf, report); err != nil {
		t.Fatal(err)
	}
	out := buf.Bytes()
	if !bytes.HasPrefix(out, []byte("%PDF-")) {
		t.Fatalf("not a PDF: %q", out[:min(20, len(out))])
	}
	if pages := bytes.Count(out, []byte("/Type /Page\n")); pages < 3 {
		t.Errorf("300 rows should take several pages, got %d", pages)
	}

	// an empty report still renders (with the "nothing to show" line)
	report.rows = nil
	buf.Reset()
	if err := renderPDF(&buf, report); err != nil {
		t.Fatal(err)
	}
}
