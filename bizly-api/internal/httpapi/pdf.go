package httpapi

import (
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-pdf/fpdf"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goregular"
)

// Table reports as PDF (clients, appointments). The Go fonts are embedded so accents and other
// alphabets (Łódź, Ελλάδα, Москва) print correctly; CJK characters are not covered.

const pdfFont = "go"

// pdfTexts holds the PDF labels per language (the frontend translations don't reach the API).
var pdfTexts = map[string]map[string]string{
	"en": {
		"generated": "Generated on %s", "page": "Page %d of {nb}", "empty": "Nothing to show.",
		"truncated": "Showing the first %d.", "search": "Search: %s", "period": "%s to %s", "staff": "Professional: %s",
		"registered":    "Registered %s to %s",
		"clients.title": "Clients", "clients.count": "%d clients",
		"clients.name": "Name", "clients.phone": "Phone", "clients.email": "Email", "clients.status": "Status", "clients.since": "Client since",
		"ACTIVE": "Active", "INACTIVE": "Inactive",
		"appointments.title": "Appointments", "appointments.count": "%d appointments · %d cancelled or no-show",
		"appointments.money": "Completed: %s · Expected: %s",
		"appointments.date":  "Date", "appointments.time": "Time", "appointments.client": "Client", "appointments.service": "Service",
		"appointments.staff": "Professional", "appointments.status": "Status", "appointments.price": "Price",
		"SCHEDULED": "Scheduled", "CONFIRMED": "Confirmed", "COMPLETED": "Completed", "CANCELLED": "Cancelled", "NO_SHOW": "No-show",
	},
	"pt-BR": {
		"generated": "Gerado em %s", "page": "Página %d de {nb}", "empty": "Nada para mostrar.",
		"truncated": "Mostrando os primeiros %d.", "search": "Busca: %s", "period": "%s a %s", "staff": "Profissional: %s",
		"registered":    "Cadastrados de %s a %s",
		"clients.title": "Clientes", "clients.count": "%d clientes",
		"clients.name": "Nome", "clients.phone": "Telefone", "clients.email": "Email", "clients.status": "Status", "clients.since": "Cliente desde",
		"ACTIVE": "Ativo", "INACTIVE": "Inativo",
		"appointments.title": "Agendamentos", "appointments.count": "%d agendamentos · %d cancelados ou faltas",
		"appointments.money": "Concluídos: %s · Previsto: %s",
		"appointments.date":  "Data", "appointments.time": "Horário", "appointments.client": "Cliente", "appointments.service": "Serviço",
		"appointments.staff": "Profissional", "appointments.status": "Status", "appointments.price": "Valor",
		"SCHEDULED": "Agendado", "CONFIRMED": "Confirmado", "COMPLETED": "Concluído", "CANCELLED": "Cancelado", "NO_SHOW": "Faltou",
	},
}

// pdfText returns the label in the language, falling back to English and then to the key.
func pdfText(locale, key string) string {
	if s, ok := pdfTexts[locale][key]; ok {
		return s
	}
	if s, ok := pdfTexts["en"][key]; ok {
		return s
	}
	return key
}

func formatDate(t time.Time, locale string) string {
	if locale == "pt-BR" {
		return t.Format("02/01/2006")
	}
	return t.Format("Jan 2, 2006")
}

var currencySymbols = map[string]string{"BRL": "R$", "USD": "$", "EUR": "€", "GBP": "£"}

// formatMoney: pt-BR "R$ 1.234,56", en "$1,234.56". Cents in, so no float rounding surprises.
func formatMoney(cents int64, currency, locale string) string {
	symbol, ok := currencySymbols[currency]
	if !ok {
		symbol = currency + " "
	}
	sign := ""
	if cents < 0 {
		sign, cents = "-", -cents
	}
	whole, frac := cents/100, cents%100
	thousands, decimal := ",", "."
	if locale == "pt-BR" {
		thousands, decimal = ".", ","
	}
	digits := strconv.FormatInt(whole, 10)
	var b strings.Builder
	for i, d := range digits {
		if i > 0 && (len(digits)-i)%3 == 0 {
			b.WriteString(thousands)
		}
		b.WriteRune(d)
	}
	amount := fmt.Sprintf("%s%s%02d", b.String(), decimal, frac)
	if locale == "pt-BR" {
		return sign + symbol + " " + amount
	}
	return sign + symbol + amount
}

type pdfColumn struct {
	header string
	weight float64 // share of the page width
	align  string  // "L" or "R"
}

type pdfReport struct {
	landscape bool
	title     string
	subtitle  string // company name, period, filters
	columns   []pdfColumn
	rows      [][]string
	summary   []string // lines printed after the table
	locale    string
	generated time.Time // in the company's time zone
}

// fitText cuts s with "…" so it fits in width (the PDF has no wrapping in table cells).
func fitText(pdf *fpdf.Fpdf, s string, width float64) string {
	if pdf.GetStringWidth(s) <= width {
		return s
	}
	runes := []rune(s)
	for len(runes) > 0 && pdf.GetStringWidth(string(runes)+"…") > width {
		runes = runes[:len(runes)-1]
	}
	return string(runes) + "…"
}

// Only black and neutral grays (R=G=B): the PDF prints the same on black-and-white printers.
func renderPDF(w io.Writer, r pdfReport) error {
	orientation := "P"
	if r.landscape {
		orientation = "L"
	}
	pdf := fpdf.New(orientation, "mm", "A4", "")
	pdf.AddUTF8FontFromBytes(pdfFont, "", goregular.TTF)
	pdf.AddUTF8FontFromBytes(pdfFont, "B", gobold.TTF)
	pdf.SetTitle(r.title, true)
	pdf.SetCreator("Bizly", true)
	// fixed dates keep the output reproducible (and don't leak the server clock)
	pdf.SetCreationDate(r.generated)
	pdf.SetModificationDate(r.generated)
	pdf.SetMargins(12, 12, 12)
	pdf.SetAutoPageBreak(true, 16)
	pdf.AliasNbPages("{nb}")

	pageW, _ := pdf.GetPageSize()
	left, _, right, _ := pdf.GetMargins()
	usable := pageW - left - right
	var total float64
	for _, c := range r.columns {
		total += c.weight
	}
	widths := make([]float64, len(r.columns))
	for i, c := range r.columns {
		widths[i] = math.Floor(usable*c.weight/total*10) / 10
	}

	tableHeader := func() {
		pdf.SetFont(pdfFont, "B", 9)
		pdf.SetFillColor(238, 238, 238)
		pdf.SetTextColor(34, 34, 34)
		for i, c := range r.columns {
			pdf.CellFormat(widths[i], 8, fitText(pdf, c.header, widths[i]-2), "B", 0, c.align, true, 0, "")
		}
		pdf.Ln(-1)
		pdf.SetFont(pdfFont, "", 9)
		pdf.SetTextColor(0, 0, 0)
	}

	pdf.SetFooterFunc(func() {
		pdf.SetY(-11)
		pdf.SetFont(pdfFont, "", 8)
		pdf.SetTextColor(96, 96, 96)
		pdf.CellFormat(usable/2, 5, fmt.Sprintf(pdfText(r.locale, "generated"), formatDate(r.generated, r.locale)+" "+r.generated.Format(timeLayout)), "", 0, "L", false, 0, "")
		pdf.CellFormat(usable/2, 5, fmt.Sprintf(pdfText(r.locale, "page"), pdf.PageNo()), "", 0, "R", false, 0, "")
	})
	// repeat the column headers on every new page
	pdf.SetHeaderFunc(func() {
		if pdf.PageNo() > 1 {
			tableHeader()
		}
	})

	pdf.AddPage()
	pdf.SetFont(pdfFont, "B", 16)
	pdf.SetTextColor(0, 0, 0)
	pdf.CellFormat(usable, 9, r.title, "", 1, "L", false, 0, "")
	if r.subtitle != "" {
		pdf.SetFont(pdfFont, "", 10)
		pdf.SetTextColor(96, 96, 96)
		pdf.MultiCell(usable, 5, r.subtitle, "", "L", false)
	}
	pdf.Ln(4)

	tableHeader()
	if len(r.rows) == 0 {
		pdf.SetTextColor(96, 96, 96)
		pdf.CellFormat(usable, 10, pdfText(r.locale, "empty"), "", 1, "C", false, 0, "")
	}
	for i, row := range r.rows {
		pdf.SetFillColor(246, 246, 246)
		for j, cell := range row {
			pdf.CellFormat(widths[j], 7, fitText(pdf, cell, widths[j]-2), "", 0, r.columns[j].align, i%2 == 1, 0, "")
		}
		pdf.Ln(-1)
	}

	if len(r.summary) > 0 {
		pdf.Ln(3)
		pdf.SetDrawColor(200, 200, 200)
		pdf.Line(left, pdf.GetY(), left+usable, pdf.GetY())
		pdf.Ln(2)
		pdf.SetFont(pdfFont, "B", 10)
		for _, line := range r.summary {
			pdf.CellFormat(usable, 6, line, "", 1, "L", false, 0, "")
		}
	}

	if err := pdf.Error(); err != nil {
		return err
	}
	return pdf.Output(w)
}

// pdfFilename keeps a download name ASCII-only and safe for the Content-Disposition header.
func pdfFilename(parts ...string) string {
	var b strings.Builder
	for _, p := range parts {
		for _, r := range stripAccents(p) { // "Serviços" -> "Servicos"
			switch {
			case r < utf8.RuneSelf && (r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-'):
				b.WriteRune(r)
			case r == ' ' || r == '_':
				b.WriteByte('-')
			}
		}
		b.WriteByte('-')
	}
	name := strings.Trim(b.String(), "-")
	if name == "" {
		name = "report"
	}
	return name + ".pdf"
}
