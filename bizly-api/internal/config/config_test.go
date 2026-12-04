package config

import (
	"strings"
	"testing"
)

func TestWithUser(t *testing.T) {
	got, err := withUser("postgresql://neondb_owner:secret@ep-x.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
		"bizly_app", "p@ss/w:rd")
	if err != nil {
		t.Fatal(err)
	}
	want := "postgresql://bizly_app:p%40ss%2Fw%3Ard@ep-x.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	for _, bad := range []string{"not a url", "psql 'postgresql://u:p@h/db'", "postgresql:///db"} {
		if _, err := withUser(bad, "u", "p"); err == nil {
			t.Errorf("%q must fail", bad)
		} else if strings.Contains(err.Error(), "p@h") {
			t.Errorf("error leaks the URL: %v", err)
		}
	}
}

func TestCleanURL(t *testing.T) {
	for _, in := range []string{
		"postgresql://u:p@h/db",
		"  postgresql://u:p@h/db\n",
		"'postgresql://u:p@h/db'",
		"\"postgresql://u:p@h/db\"",
	} {
		if got := cleanURL(in); got != "postgresql://u:p@h/db" {
			t.Errorf("cleanURL(%q) = %q", in, got)
		}
	}
}

func TestLoadDerivesAppURL(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("EMBEDDED_PG", "false")
	t.Setenv("OWNER_DATABASE_URL", "postgres://owner:pw@db.example.com/bizly?sslmode=require")
	t.Setenv("APP_DATABASE_URL", "")
	t.Setenv("DB_APP_PASSWORD", "app-password")
	t.Setenv("JWT_SECRET", strings.Repeat("x", 32))
	t.Setenv("HTTP_ADDR", "")
	t.Setenv("PORT", "10000")
	t.Setenv("PROXY_SECRET", "")

	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.ProvisionAppUser || cfg.AppDatabaseURL != "postgres://bizly_app:app-password@db.example.com/bizly?sslmode=require" {
		t.Errorf("app URL not derived: %+v", cfg)
	}
	if cfg.HTTPAddr != ":10000" {
		t.Errorf("HTTPAddr = %q, want :10000", cfg.HTTPAddr)
	}

	t.Setenv("PROXY_SECRET", "short")
	if _, err := Load(); err == nil {
		t.Error("a short PROXY_SECRET must be refused")
	}
	t.Setenv("PROXY_SECRET", "")

	t.Setenv("NO_RATE_LIMITS", "true")
	if _, err := Load(); err == nil {
		t.Error("NO_RATE_LIMITS must be refused in production")
	}
}
