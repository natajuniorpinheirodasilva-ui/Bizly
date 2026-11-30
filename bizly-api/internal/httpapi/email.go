package httpapi

import (
	"net/mail"
	"strings"
	"unicode"
)

// validEmail is stricter than the RFC: plain address only, ASCII only and a
// dot in the domain ("a@gmail.com" ok; "a@localhost" and "a@não.com" not).
func validEmail(email string) bool {
	if len(email) > 254 {
		return false
	}

	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email {
		return false
	}

	for _, r := range email {
		if r > unicode.MaxASCII {
			return false
		}
	}

	_, domain, _ := strings.Cut(email, "@")
	return strings.Contains(domain, ".")
}
