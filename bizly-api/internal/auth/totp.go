package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"strings"
	"time"
)

// TOTP (RFC 6238): the 6-digit codes of Google Authenticator and similar apps, used for the admin area.
// Standard library only: HMAC-SHA1, 30-second steps.

const totpStep = 30

var b32 = base32.StdEncoding.WithPadding(base32.NoPadding)

// NewTOTPSecret returns a random 160-bit secret in base32, the format authenticator apps accept.
func NewTOTPSecret() (string, error) {
	buf := make([]byte, 20)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return b32.EncodeToString(buf), nil
}

// DecodeTOTPSecret accepts the base32 secret with or without spaces/padding, any case.
func DecodeTOTPSecret(s string) ([]byte, error) {
	s = strings.ToUpper(strings.NewReplacer(" ", "", "-", "", "=", "").Replace(s))
	key, err := b32.DecodeString(s)
	if err != nil {
		return nil, fmt.Errorf("invalid base32 secret: %w", err)
	}
	if len(key) < 16 {
		return nil, fmt.Errorf("secret too short: %d bytes, need at least 16", len(key))
	}
	return key, nil
}

// totpAt is the code for one time step, with `digits` digits.
func totpAt(key []byte, step int64, digits int) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step))
	mac := hmac.New(sha1.New, key)
	mac.Write(msg[:])
	sum := mac.Sum(nil)
	off := sum[len(sum)-1] & 0x0f
	bin := binary.BigEndian.Uint32(sum[off:off+4]) & 0x7fffffff
	mod := uint32(1)
	for i := 0; i < digits; i++ {
		mod *= 10
	}
	return fmt.Sprintf("%0*d", digits, bin%mod)
}

// VerifyTOTP checks a 6-digit code against the current step and one step on each side (clock drift).
// It returns the matching step so callers can refuse a code that was already used (replay).
func VerifyTOTP(key []byte, code string, now time.Time) (int64, bool) {
	code = strings.TrimSpace(code)
	if len(code) != 6 {
		return 0, false
	}
	current := now.Unix() / totpStep
	for _, step := range []int64{current, current - 1, current + 1} {
		if subtle.ConstantTimeCompare([]byte(totpAt(key, step, 6)), []byte(code)) == 1 {
			return step, true
		}
	}
	return 0, false
}

// TOTPURI is the otpauth:// link an authenticator app imports (as text or QR code).
func TOTPURI(secret, account string) string {
	return fmt.Sprintf("otpauth://totp/Bizly%%20admin:%s?secret=%s&issuer=Bizly&algorithm=SHA1&digits=6&period=30",
		account, secret)
}
