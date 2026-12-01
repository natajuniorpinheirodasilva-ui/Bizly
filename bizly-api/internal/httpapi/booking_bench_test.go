package httpapi

import (
	"fmt"
	"testing"
	"time"
)

// go test ./internal/httpapi -run '^$' -bench ComputeSlots -benchmem
// A worst-case day: open 12 h, 15 min steps, every professional with 12 appointments.
func BenchmarkComputeSlots(b *testing.B) {
	sp, _ := time.LoadLocation("America/Sao_Paulo")
	day := time.Date(2026, time.December, 2, 0, 0, 0, 0, sp)
	for _, n := range []int{1, 10, 50, 100} {
		staff := make([]string, n)
		busy := map[string][]busyInterval{}
		for i := range staff {
			id := fmt.Sprintf("staff-%d", i)
			staff[i] = id
			for h := range 12 { // one 30 min appointment per hour, 08:00 to 19:30
				start := day.Add(time.Duration(8+h)*time.Hour + time.Duration(i%2)*30*time.Minute)
				busy[id] = append(busy[id], busyInterval{start, start.Add(30 * time.Minute)})
			}
		}
		b.Run(fmt.Sprintf("staff=%d", n), func(b *testing.B) {
			for b.Loop() {
				computeSlots(day, "08:00", "20:00", 30*time.Minute, 15*time.Minute, staff, busy, day)
			}
		})
	}
}
