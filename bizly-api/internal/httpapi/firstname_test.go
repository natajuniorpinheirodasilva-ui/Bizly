package httpapi

import "testing"

func TestFirstNameKey(t *testing.T) {
	cases := map[string]string{"Rafael Souza": "rafael", "  rafael ": "rafael", "Júlia Lima": "julia", "JOÃO": "joao", "": ""}
	for in, want := range cases {
		if got := firstNameKey(in); got != want {
			t.Errorf("firstNameKey(%q) = %q, want %q", in, got, want)
		}
	}
	if firstNameKey("Ana Souza") == firstNameKey("Rafael Souza") {
		t.Error("different first names must not match")
	}
}
