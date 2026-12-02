package clerk_test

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
	"testing"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/clerk"
)

func BenchmarkVerifyTokenCached(b *testing.B) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		b.Fatalf("rsa keygen: %v", err)
	}
	jwks := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"keys": []map[string]string{{
				"kid": "k1",
				"kty": "RSA",
				"use": "sig",
				"alg": "RS256",
				"n":   base64.RawURLEncoding.EncodeToString(priv.N.Bytes()),
				"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(priv.E)).Bytes()),
			}},
		})
	}))
	defer jwks.Close()

	client := clerk.NewClient(config.Config{
		Env:            "production",
		ClerkIssuerURL: "https://example.clerk.accounts.dev",
		ClerkJWKSURL:   jwks.URL,
	})

	hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT", "kid": "k1"})
	pld, _ := json.Marshal(map[string]any{
		"sub":   "user_bench",
		"iss":   "https://example.clerk.accounts.dev",
		"exp":   time.Now().Add(1 * time.Hour).Unix(),
		"email": "bench@example.com",
	})
	in := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pld)
	sum := sha256.Sum256([]byte(in))
	sig, _ := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	tok := in + "." + base64.RawURLEncoding.EncodeToString(sig)

	ctx := context.Background()
	if _, ok := client.VerifyToken(ctx, tok); !ok {
		b.Fatalf("warm-up VerifyToken failed")
	}

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok := client.VerifyToken(ctx, tok); !ok {
			b.Fatalf("VerifyToken failed")
		}
	}
}
