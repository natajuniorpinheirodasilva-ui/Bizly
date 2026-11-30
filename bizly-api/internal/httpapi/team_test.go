package httpapi

import "testing"

func TestInviteToken(t *testing.T) {
	token, hash, err := newInviteToken()
	if err != nil {
		t.Fatal(err)
	}
	if len(token) < 40 {
		t.Errorf("token too short: %d chars", len(token))
	}
	if hash != hashInviteToken(token) {
		t.Error("stored hash must match the token's hash")
	}
	if hash == token {
		t.Error("the database must not store the token itself")
	}
	other, _, _ := newInviteToken()
	if other == token {
		t.Error("two invitations got the same token")
	}
}

func TestIsManager(t *testing.T) {
	for role, want := range map[string]bool{"OWNER": true, "ADMIN": true, "STAFF": false, "": false} {
		if got := isManager(role); got != want {
			t.Errorf("isManager(%q) = %v, want %v", role, got, want)
		}
	}
}
