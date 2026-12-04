// Package config loads settings from environment variables (and .env in dev).
package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"

	"bizly-api/internal/auth"
)

type Config struct {
	Env      string // "development" or "production"
	HTTPAddr string

	// Embedded Postgres (development only)
	EmbeddedPG      bool
	EmbeddedPGDir   string
	EmbeddedPGPort  uint32
	EmbeddedPGCache string // binaries cache; empty = <EmbeddedPGDir>/cache

	DBName        string
	OwnerUser     string // runs migrations
	OwnerPassword string
	AppUser       string // used by the API, subject to RLS
	AppPassword   string

	OwnerDatabaseURL string
	AppDatabaseURL   string

	// ProvisionAppUser: the API creates/updates the app role itself (managed Postgres such as Neon,
	// where APP_DATABASE_URL is derived from OWNER_DATABASE_URL and DB_APP_PASSWORD).
	ProvisionAppUser bool

	JWTSecret string

	// ProxySecret: requests carrying it in X-Origin-Secret came through our frontend's edge
	// (Vercel), so their X-Forwarded-For can be trusted. Empty = no such proxy.
	ProxySecret string

	// Platform admin (/api/v1/admin): emails allowed (ADMIN_EMAILS, comma-separated) and the 2FA secret
	// (ADMIN_TOTP_SECRET, base32). Both live only in the server environment; empty = admin area off.
	AdminEmails     []string
	AdminTOTPSecret []byte

	// Web push (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY from go run ./cmd/vapid-keys; VAPID_SUBJECT a
	// mailto: or https: contact for the push services). Empty keys = notifications off.
	VAPIDPublicKey  string
	VAPIDPrivateKey string
	VAPIDSubject    string

	// NoRateLimits (NO_RATE_LIMITS=true) turns the per-IP/per-account limits off for local end-to-end
	// tests. Refused outside development with the embedded Postgres.
	NoRateLimits bool
}

func Load() (Config, error) {
	_ = godotenv.Load() // .env is optional

	cfg := Config{
		Env:              getEnv("APP_ENV", "development"),
		HTTPAddr:         httpAddr(),
		EmbeddedPG:       getEnv("EMBEDDED_PG", "true") == "true",
		EmbeddedPGDir:    getEnv("EMBEDDED_PG_DIR", ".data"),
		DBName:           getEnv("DB_NAME", "bizly"),
		OwnerUser:        getEnv("DB_OWNER_USER", "bizly_owner"),
		OwnerPassword:    os.Getenv("DB_OWNER_PASSWORD"),
		AppUser:          getEnv("DB_APP_USER", "bizly_app"),
		AppPassword:      os.Getenv("DB_APP_PASSWORD"),
		OwnerDatabaseURL: cleanURL(os.Getenv("OWNER_DATABASE_URL")),
		AppDatabaseURL:   cleanURL(os.Getenv("APP_DATABASE_URL")),
		JWTSecret:        os.Getenv("JWT_SECRET"),
		ProxySecret:      os.Getenv("PROXY_SECRET"),
		VAPIDPublicKey:   strings.TrimSpace(os.Getenv("VAPID_PUBLIC_KEY")),
		VAPIDPrivateKey:  strings.TrimSpace(os.Getenv("VAPID_PRIVATE_KEY")),
		VAPIDSubject:     getEnv("VAPID_SUBJECT", "mailto:suporte@bizly.app"),
	}

	port, err := strconv.ParseUint(getEnv("EMBEDDED_PG_PORT", "5433"), 10, 32)
	if err != nil {
		return Config{}, fmt.Errorf("invalid EMBEDDED_PG_PORT: %w", err)
	}
	cfg.EmbeddedPGPort = uint32(port)

	if cfg.EmbeddedPG {
		if cfg.Env == "production" {
			return Config{}, errors.New("EMBEDDED_PG must not be used in production")
		}
		if cfg.OwnerPassword == "" || cfg.AppPassword == "" {
			return Config{}, errors.New("DB_OWNER_PASSWORD and DB_APP_PASSWORD are required (see .env.example)")
		}
		cfg.OwnerDatabaseURL = postgresURL(cfg.OwnerUser, cfg.OwnerPassword, cfg.EmbeddedPGPort, cfg.DBName)
		cfg.AppDatabaseURL = postgresURL(cfg.AppUser, cfg.AppPassword, cfg.EmbeddedPGPort, cfg.DBName)
	}

	cfg.NoRateLimits = os.Getenv("NO_RATE_LIMITS") == "true"
	if cfg.NoRateLimits && (cfg.Env == "production" || !cfg.EmbeddedPG) {
		return Config{}, errors.New("NO_RATE_LIMITS is only for local tests (embedded Postgres, not production)")
	}

	if !cfg.EmbeddedPG && cfg.AppDatabaseURL == "" && cfg.OwnerDatabaseURL != "" && cfg.AppPassword != "" {
		appURL, err := withUser(cfg.OwnerDatabaseURL, cfg.AppUser, cfg.AppPassword)
		if err != nil {
			return Config{}, err
		}
		cfg.AppDatabaseURL = appURL
		cfg.ProvisionAppUser = true
	}

	if cfg.OwnerDatabaseURL == "" || cfg.AppDatabaseURL == "" {
		return Config{}, errors.New("without embedded Postgres, set OWNER_DATABASE_URL plus APP_DATABASE_URL or DB_APP_PASSWORD")
	}

	if len(cfg.JWTSecret) < 32 {
		return Config{}, errors.New("JWT_SECRET must be at least 32 characters")
	}

	if emails := os.Getenv("ADMIN_EMAILS"); emails != "" {
		for _, e := range strings.Split(emails, ",") {
			if e = strings.ToLower(strings.TrimSpace(e)); e != "" {
				cfg.AdminEmails = append(cfg.AdminEmails, e)
			}
		}
		key, err := auth.DecodeTOTPSecret(os.Getenv("ADMIN_TOTP_SECRET"))
		if err != nil {
			return Config{}, fmt.Errorf("ADMIN_EMAILS is set, so ADMIN_TOTP_SECRET must be a valid secret (go run ./cmd/admin-totp): %w", err)
		}
		cfg.AdminTOTPSecret = key
	}

	if (cfg.VAPIDPublicKey == "") != (cfg.VAPIDPrivateKey == "") {
		return Config{}, errors.New("set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (go run ./cmd/vapid-keys), or neither")
	}
	if !strings.HasPrefix(cfg.VAPIDSubject, "mailto:") && !strings.HasPrefix(cfg.VAPIDSubject, "https://") {
		return Config{}, errors.New("VAPID_SUBJECT must start with mailto: or https://")
	}

	if cfg.ProxySecret != "" && len(cfg.ProxySecret) < 32 {
		return Config{}, errors.New("PROXY_SECRET must be at least 32 characters")
	}

	return cfg, nil
}

// httpAddr: HTTP_ADDR, or all interfaces on $PORT (Render and similar hosts set it).
func httpAddr() string {
	if v := os.Getenv("HTTP_ADDR"); v != "" {
		return v
	}
	if port := os.Getenv("PORT"); port != "" {
		return ":" + port
	}
	return "127.0.0.1:8080"
}

// cleanURL drops what usually comes along when a connection string is copied from a dashboard:
// surrounding spaces/newlines and quotes.
func cleanURL(s string) string {
	return strings.Trim(strings.TrimSpace(s), `'"`)
}

// withUser returns rawURL with its credentials replaced, keeping host, database and options.
// Errors never include the URL: it holds the password.
func withUser(rawURL, user, password string) (string, error) {
	if !strings.HasPrefix(rawURL, "postgres://") && !strings.HasPrefix(rawURL, "postgresql://") {
		return "", errors.New("invalid OWNER_DATABASE_URL: it must start with postgresql:// (paste only the connection string, not the psql command)")
	}
	u, err := url.Parse(rawURL)
	if err != nil {
		return "", errors.New("invalid OWNER_DATABASE_URL: malformed URL (a special character in the password may need to be percent-encoded)")
	}
	if u.Host == "" {
		return "", errors.New("invalid OWNER_DATABASE_URL: missing host")
	}
	u.User = url.UserPassword(user, password)
	return u.String(), nil
}

func postgresURL(user, password string, port uint32, db string) string {
	u := url.URL{
		Scheme:   "postgres",
		User:     url.UserPassword(user, password),
		Host:     fmt.Sprintf("localhost:%d", port),
		Path:     fmt.Sprintf("/%s", db),
		RawQuery: "sslmode=disable",
	}

	return u.String()
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
