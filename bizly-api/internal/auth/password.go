// Package auth handles password hashing and JWT tokens
package auth

import "github.com/alexedwards/argon2id"

// HashPassword generates the password hash using Argon2id
func HashPassword(plain string) (string, error) {
	return argon2id.CreateHash(plain, argon2id.DefaultParams)
}

// CheckPassword reports whether plain matches the stored Argon2id hash
func CheckPassword(hash, plain string) bool {
	match, err := argon2id.ComparePasswordAndHash(plain, hash)
	return err == nil && match
}
