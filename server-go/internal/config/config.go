package config

import (
	"bufio"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Config holds validated application configuration. Business code must read this struct instead of os.Getenv.
type Config struct {
	Env               string
	Port              string
	DatabaseURL       string
	DirectDatabaseURL string

	CORSAllowedOrigins []string
	AppOrigin          string

	ClerkSecretKey            string
	ClerkIssuerURL            string
	ClerkJWKSURL              string
	ClerkWebhookSigningSecret string
	ClerkAuthorizedParties    []string
	AdminUserIDs              []string

	R2AccountID       string
	R2AccessKeyID     string
	R2SecretAccessKey string
	R2BucketName      string
	R2PublicBaseURL   string
	R2Region          string

	CloudflareAccountID string
	CloudflareAPIToken  string
	CloudflareZoneID    string
	TurnstileSecretKey  string

	RazorpayKeyID         string
	RazorpayKeySecret     string
	RazorpayWebhookSecret string

	AssetSigningSecret string
	ShareCookieSecret  string
	WorkerEnqueueURL   string
	WorkerSharedSecret string

	HTTPReadHeaderTimeout time.Duration
	HTTPReadTimeout       time.Duration
	HTTPWriteTimeout      time.Duration
	HTTPIdleTimeout       time.Duration
	MaxBodyBytes          int64
}

// LoadDotEnv loads key=value pairs from the first existing file without overriding OS env vars.
func LoadDotEnv(paths ...string) {
	for _, p := range paths {
		f, err := os.Open(filepath.Clean(p))
		if err != nil {
			continue
		}
		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			idx := strings.IndexByte(line, '=')
			if idx <= 0 {
				continue
			}
			k := strings.TrimSpace(line[:idx])
			v := strings.Trim(strings.TrimSpace(line[idx+1:]), `"'`)
			if _, exists := os.LookupEnv(k); !exists {
				_ = os.Setenv(k, v)
			}
		}
		_ = f.Close()
	}
}

func readEnv(keys ...string) string {
	for _, k := range keys {
		if v := strings.TrimSpace(os.Getenv(k)); v != "" {
			return v
		}
	}
	return ""
}

func splitCSV(raw string) []string {
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimRight(strings.TrimSpace(p), "/"); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

// Load reads environment variables into a typed Config and validates invariants.
func Load() (Config, error) {
	port := readEnv("GO_PORT", "PORT")
	if port == "" {
		port = "3001"
	}
	envName := readEnv("NODE_ENV", "APP_ENV")
	if envName == "" {
		envName = "development"
	}
	r2Region := readEnv("R2_REGION")
	if r2Region == "" {
		r2Region = "auto"
	}

	appOrigin := strings.TrimRight(readEnv("VITE_APP_ORIGIN", "APP_ORIGIN"), "/")
	azp := splitCSV(readEnv("CLERK_AUTHORIZED_PARTIES"))
	if len(azp) == 0 && appOrigin != "" {
		azp = []string{appOrigin}
	}

	clerkIssuer := strings.TrimRight(readEnv("CLERK_ISSUER_URL"), "/")
	clerkJWKS := readEnv("CLERK_JWKS_URL")
	if clerkIssuer == "" && clerkJWKS == "" {
		clerkIssuer = deriveClerkIssuerFromPublishableKey(readEnv(
			"CLERK_PUBLISHABLE_KEY",
			"VITE_CLERK_PUBLISHABLE_KEY",
			"NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
		))
	}

	cfg := Config{
		Env:                       envName,
		Port:                      port,
		DatabaseURL:               readEnv("DATABASE_URL"),
		DirectDatabaseURL:         readEnv("DIRECT_DATABASE_URL", "DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING", "DATABASE_URL"),
		CORSAllowedOrigins:        splitCSV(readEnv("CORS_ALLOWED_ORIGINS")),
		AppOrigin:                 appOrigin,
		ClerkSecretKey:            readEnv("CLERK_SECRET_KEY"),
		ClerkIssuerURL:            clerkIssuer,
		ClerkJWKSURL:              clerkJWKS,
		ClerkWebhookSigningSecret: readEnv("CLERK_WEBHOOK_SIGNING_SECRET", "CLERK_WEBHOOK_SECRET"),
		ClerkAuthorizedParties:    azp,
		AdminUserIDs:              splitCSV(readEnv("ADMIN_USER_IDS")),
		R2AccountID:               readEnv("R2_ACCOUNT_ID"),
		R2AccessKeyID:             readEnv("R2_ACCESS_KEY_ID"),
		R2SecretAccessKey:         readEnv("R2_SECRET_ACCESS_KEY"),
		R2BucketName:              readEnv("R2_BUCKET_NAME"),
		R2PublicBaseURL:           strings.TrimRight(readEnv("R2_PUBLIC_BASE_URL", "R2_PUBLIC_URL"), "/"),
		R2Region:                  r2Region,
		CloudflareAccountID:       readEnv("CLOUDFLARE_ACCOUNT_ID", "CF_ACCOUNT_ID"),
		CloudflareAPIToken:        readEnv("CLOUDFLARE_API_TOKEN", "CF_API_TOKEN"),
		CloudflareZoneID:          readEnv("CLOUDFLARE_ZONE_ID"),
		TurnstileSecretKey:        readEnv("TURNSTILE_SECRET_KEY"),
		RazorpayKeyID:             readEnv("RAZORPAY_KEY_ID"),
		RazorpayKeySecret:         readEnv("RAZORPAY_KEY_SECRET"),
		RazorpayWebhookSecret:     readEnv("RAZORPAY_WEBHOOK_SECRET"),
		AssetSigningSecret:        readEnv("ASSET_SIGNING_SECRET"),
		ShareCookieSecret:         readEnv("SHARE_COOKIE_SECRET"),
		WorkerEnqueueURL:          readEnv("WORKER_ENQUEUE_URL"),
		WorkerSharedSecret:        readEnv("WORKER_SHARED_SECRET"),
		HTTPReadHeaderTimeout:     10 * time.Second,
		HTTPReadTimeout:           30 * time.Second,
		HTTPWriteTimeout:          60 * time.Second,
		HTTPIdleTimeout:           120 * time.Second,
		MaxBodyBytes:              2 << 20, // 2 MB default JSON limit
	}

	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// Validate performs fail-fast configuration checks at startup.
func (c Config) Validate() error {
	if c.Port == "" {
		return fmt.Errorf("config: PORT must not be empty")
	}
	if c.Env == "production" {
		if c.DatabaseURL == "" {
			return fmt.Errorf("config: DATABASE_URL is required in production")
		}
		if c.ClerkSecretKey == "" {
			return fmt.Errorf("config: CLERK_SECRET_KEY is required in production")
		}
		if c.ClerkIssuerURL == "" && c.ClerkJWKSURL == "" {
			return fmt.Errorf("config: CLERK_ISSUER_URL or CLERK_JWKS_URL is required in production")
		}
		if c.ClerkWebhookSigningSecret == "" {
			return fmt.Errorf("config: CLERK_WEBHOOK_SIGNING_SECRET is required in production")
		}
		if c.ShareCookieSecret == "" {
			return fmt.Errorf("config: SHARE_COOKIE_SECRET is required in production")
		}
		if c.AssetSigningSecret == "" {
			return fmt.Errorf("config: ASSET_SIGNING_SECRET is required in production")
		}
		if !c.IsR2Configured() {
			return fmt.Errorf("config: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME are required in production")
		}
	}
	hasAnyR2 := c.R2AccountID != "" || c.R2AccessKeyID != "" || c.R2SecretAccessKey != "" || c.R2BucketName != ""
	hasAllR2 := c.R2AccountID != "" && c.R2AccessKeyID != "" && c.R2SecretAccessKey != "" && c.R2BucketName != ""
	if hasAnyR2 && !hasAllR2 {
		return fmt.Errorf("config: partial R2 credentials provided; set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME together")
	}
	return nil
}

// IsR2Configured reports whether all required Cloudflare R2 credentials are set.
func (c Config) IsR2Configured() bool {
	return c.R2AccountID != "" && c.R2AccessKeyID != "" && c.R2SecretAccessKey != "" && c.R2BucketName != ""
}

func deriveClerkIssuerFromPublishableKey(pk string) string {
	pk = strings.TrimSpace(pk)
	var encoded string
	switch {
	case strings.HasPrefix(pk, "pk_test_"):
		encoded = strings.TrimPrefix(pk, "pk_test_")
	case strings.HasPrefix(pk, "pk_live_"):
		encoded = strings.TrimPrefix(pk, "pk_live_")
	default:
		return ""
	}
	if encoded == "" {
		return ""
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		raw, err = base64.RawStdEncoding.DecodeString(encoded)
		if err != nil {
			return ""
		}
	}
	domain := strings.TrimSuffix(strings.TrimSpace(string(raw)), "$")
	if domain == "" || !strings.Contains(domain, ".") {
		return ""
	}
	return "https://" + domain
}
