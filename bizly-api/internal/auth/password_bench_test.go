package auth

import (
	"testing"

	"github.com/alexedwards/argon2id"
)

// go test ./internal/auth -run '^$' -bench Password -benchmem
// Compares the cost of checking a password with the old (library default) and the current params.
func BenchmarkCheckPassword(b *testing.B) {
	oldHash, _ := argon2id.CreateHash("senha12345", argon2id.DefaultParams)
	newHash, _ := HashPassword("senha12345")
	b.Run("old-default-64MiB", func(b *testing.B) {
		for b.Loop() {
			CheckPassword(oldHash, "senha12345")
		}
	})
	b.Run("owasp-19MiB", func(b *testing.B) {
		for b.Loop() {
			CheckPassword(newHash, "senha12345")
		}
	})
}
