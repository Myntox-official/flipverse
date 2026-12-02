package clerk

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"flipbook/server-go/internal/config"
	svix "github.com/svix/svix-webhooks/go"
)

func signJWT(t *testing.T, priv *rsa.PrivateKey, kid string, claims map[string]any) string {
	t.Helper()
	hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT", "kid": kid})
	pld, _ := json.Marshal(claims)
	in := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pld)
	sum := sha256.Sum256([]byte(in))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return in + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestVerifyToken_ValidExpiredWrongAzpAndSingleflightKeyRotation(t *testing.T) {
	priv1, _ := rsa.GenerateKey(rand.Reader, 2048)
	priv2, _ := rsa.GenerateKey(rand.Reader, 2048)

	var activeKey atomic.Int32
	var jwksHits atomic.Int32
	activeKey.Store(1)

	jwksSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		jwksHits.Add(1)
		k := priv1
		kid := "k1"
		if activeKey.Load() == 2 {
			k = priv2
			kid = "k2"
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"keys": []map[string]string{{
				"kid": kid,
				"kty": "RSA",
				"use": "sig",
				"alg": "RS256",
				"n":   base64.RawURLEncoding.EncodeToString(k.N.Bytes()),
				"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(k.E)).Bytes()),
			}},
		})
	}))
	defer jwksSrv.Close()

	client := NewClient(config.Config{
		ClerkIssuerURL:         "https://example.clerk.accounts.dev",
		ClerkJWKSURL:           jwksSrv.URL,
		ClerkAuthorizedParties: []string{"https://app.example.com"},
	})

	// 1. Valid JWT + valid azp
	validTok := signJWT(t, priv1, "k1", map[string]any{
		"sub":            "user_abc",
		"iss":            "https://example.clerk.accounts.dev",
		"azp":            "https://app.example.com",
		"exp":            time.Now().Add(5 * time.Minute).Unix(),
		"email":          "a@example.com",
		"email_verified": true,
	})
	id, ok := client.VerifyToken(context.Background(), validTok)
	if !ok || id.ClerkUserID != "user_abc" || id.Email != "a@example.com" {
		t.Fatalf("expected valid token verification, got ok=%v id=%+v", ok, id)
	}

	// 2. Cached JWKS should handle concurrent requests without hitting JWKS endpoint again
	var wg sync.WaitGroup
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, ok := client.VerifyToken(context.Background(), validTok); !ok {
				t.Errorf("concurrent verify failed")
			}
		}()
	}
	wg.Wait()
	if hits := jwksHits.Load(); hits != 1 {
		t.Fatalf("expected 1 JWKS hit due to cache, got %d", hits)
	}

	// 3. Wrong azp rejected
	badAzp := signJWT(t, priv1, "k1", map[string]any{
		"sub": "user_abc",
		"iss": "https://example.clerk.accounts.dev",
		"azp": "https://evil.example.com",
		"exp": time.Now().Add(5 * time.Minute).Unix(),
	})
	if _, ok := client.VerifyToken(context.Background(), badAzp); ok {
		t.Fatalf("expected wrong azp to be rejected")
	}

	// 4. Expired JWT rejected
	expired := signJWT(t, priv1, "k1", map[string]any{
		"sub": "user_abc",
		"iss": "https://example.clerk.accounts.dev",
		"azp": "https://app.example.com",
		"exp": time.Now().Add(-5 * time.Minute).Unix(),
	})
	if _, ok := client.VerifyToken(context.Background(), expired); ok {
		t.Fatalf("expected expired JWT to be rejected")
	}

	// 5. Rotated kid refreshes JWKS via singleflight
	activeKey.Store(2)
	rotated := signJWT(t, priv2, "k2", map[string]any{
		"sub": "user_rotated",
		"iss": "https://example.clerk.accounts.dev",
		"azp": "https://app.example.com",
		"exp": time.Now().Add(5 * time.Minute).Unix(),
	})
	if id, ok := client.VerifyToken(context.Background(), rotated); !ok || id.ClerkUserID != "user_rotated" {
		t.Fatalf("expected rotated kid token to verify, got ok=%v", ok)
	}
}

func TestVerifyWebhook_SvixSignature(t *testing.T) {
	secret := "whsec_" + base64.StdEncoding.EncodeToString([]byte("test-svix-signing-key-24"))
	wh, err := svix.NewWebhook(secret)
	if err != nil {
		t.Fatalf("svix new: %v", err)
	}
	payload := []byte(`{"type":"user.created","timestamp":1700000000000,"data":{"id":"user_1"}}`)
	now := time.Now()
	sig, err := wh.Sign("msg_123", now, payload)
	if err != nil {
		t.Fatalf("svix sign: %v", err)
	}

	hdr := http.Header{}
	hdr.Set("svix-id", "msg_123")
	hdr.Set("svix-timestamp", base10(now.Unix()))
	hdr.Set("svix-signature", sig)

	evt, err := VerifyWebhook(payload, hdr, secret)
	if err != nil || evt.SvixID != "msg_123" || evt.Type != "user.created" {
		t.Fatalf("expected valid webhook verification, got evt=%+v err=%v", evt, err)
	}

	// Tampered body must fail verification
	tampered := []byte(`{"type":"user.deleted","timestamp":1700000000000,"data":{"id":"user_1"}}`)
	if _, err := VerifyWebhook(tampered, hdr, secret); err == nil {
		t.Fatalf("expected tampered webhook payload to fail")
	}
}

func base10(v int64) string {
	b, _ := json.Marshal(v)
	return string(b)
}
