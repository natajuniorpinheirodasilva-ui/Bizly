package httpapi

import (
	"bytes"
	"fmt"
	"testing"
	"time"
)

// go test ./internal/httpapi -run '^$' -bench RenderPDF -benchmem
func BenchmarkRenderPDF(b *testing.B) {
	for _, n := range []int{1000, 5000, 10000} {
		report := pdfReport{
			landscape: true,
			title:     "Agendamentos",
			locale:    "pt-BR",
			columns: []pdfColumn{{"Data", 1.4, "L"}, {"Horário", 1.2, "L"}, {"Cliente", 2.6, "L"}, {"Serviço", 2.4, "L"},
				{"Profissional", 2, "L"}, {"Status", 1.4, "L"}, {"Valor", 1.3, "R"}},
			generated: time.Now(),
		}
		for i := range n {
			report.rows = append(report.rows, []string{"24/11/2026", "09:30–10:00", fmt.Sprintf("João Conceição %d", i),
				"Corte + barba", "Carlos Mendes", "Concluído", "R$ 70,00"})
		}
		b.Run(fmt.Sprintf("rows=%d", n), func(b *testing.B) {
			var size int
			for b.Loop() {
				var buf bytes.Buffer
				if err := renderPDF(&buf, report); err != nil {
					b.Fatal(err)
				}
				size = buf.Len()
			}
			b.ReportMetric(float64(size)/1024, "KB/pdf")
		})
	}
}
