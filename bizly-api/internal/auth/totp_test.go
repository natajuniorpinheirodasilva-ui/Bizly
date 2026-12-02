package auth

import (
	"testing"
	"time"
)

// RFC 6238 appendix B, SHA1 key "12345678901234567890" (8 digits).
func TestTOTPRFCVectors(t *testing.T) {
	key := []byte("12345678901234567890")
	cases := map[int64]string{59: "94287082", 1111111109: "07081804", 1234567890: "89005924", 2000000000: "69279037"}
	for unix, want := range cases {
		if got := totpAt(key, unix/totpStep, 8); got != want {
			t.Errorf("t=%d: got %s, want %s", unix, got, want)
		}
	}
}

func TestVerifyTOTP(t *testing.T) {
	secret, err := NewTOTPSecret()
	if err != nil {
		t.Fatal(err)
	}
	key, err := DecodeTOTPSecret(secret)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1_800_000_000, 0)
	step := now.Unix() / totpStep
	code := totpAt(key, step, 6)

	if got, ok := VerifyTOTP(key, code, now); !ok || got != step {
		t.Fatalf("current code: ok=%v step=%d", ok, got)
	}
	if _, ok := VerifyTOTP(key, code, now.Add(totpStep*time.Second)); !ok {
		t.Error("one step of clock drift should pass")
	}
	if _, ok := VerifyTOTP(key, code, now.Add(3*totpStep*time.Second)); ok {
		t.Error("an old code must fail")
	}
	for _, bad := range []string{"", "12345", "1234567", "abcdef"} {
		if _, ok := VerifyTOTP(key, bad, now); ok {
			t.Errorf("%q must fail", bad)
		}
	}
	if _, err := DecodeTOTPSecret("JBSWY3DP"); err == nil {
		t.Error("a 5-byte secret must be refused")
	}
}
