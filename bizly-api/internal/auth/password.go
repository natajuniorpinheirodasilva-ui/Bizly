// Package auth handles password hashing and JWT tokens
package auth

import "github.com/alexedwards/argon2id"

// Params follows OWASP's recommendation for Argon2id on web servers (19 MiB, 2 iterations,
// parallelism 1). The library's DefaultParams use 64 MiB per hash: 50 logins at once would need
// over 3 GB of RAM. Each hash stores its own params, so older hashes keep working.
var Params = &argon2id.Params{
	Memory:      19 * 1024, // KiB
	Iterations:  2,
	Parallelism: 1,
	SaltLength:  16,
	KeyLength:   32,
}

// HashPassword generates the password hash using Argon2id
func HashPassword(plain string) (string, error) {
	return argon2id.CreateHash(plain, Params)
}

// CheckPassword reports whether plain matches the stored Argon2id hash
func CheckPassword(hash, plain string) bool {
	match, err := argon2id.ComparePasswordAndHash(plain, hash)
	return err == nil && match
}

// NeedsRehash reports whether a stored hash was made with other params (e.g. the old defaults),
// so it can be replaced after a successful login.
func NeedsRehash(hash string) bool {
	p, _, _, err := argon2id.DecodeHash(hash)
	if err != nil {
		return true
	}
	return p.Memory != Params.Memory || p.Iterations != Params.Iterations ||
		p.Parallelism != Params.Parallelism || p.KeyLength != Params.KeyLength
}
