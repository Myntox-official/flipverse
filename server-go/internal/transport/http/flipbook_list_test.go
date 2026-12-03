package http_test

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io/fs"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/service"
	transporthttp "flipbook/server-go/internal/transport/http"
	"flipbook/server-go/internal/transport/http/handler"
	"flipbook/server-go/migrations"
)

func signListTestJWT(priv *rsa.PrivateKey, sub, orgID, orgRole string) string {
	hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT", "kid": "k1"})
	claims := map[string]any{
		"sub":   sub,
		"iss":   "https://example.clerk.accounts.dev",
		"exp":   time.Now().Add(5 * time.Minute).Unix(),
		"email": sub + "@example.com",
	}
	if orgID != "" {
		claims["org_id"] = orgID
		claims["org_role"] = orgRole
	}
	pld, _ := json.Marshal(claims)
	in := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pld)
	sum := sha256.Sum256([]byte(in))
	sig, _ := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	return in + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestEmbeddedMigrationsAndWorkspaceEbooksList(t *testing.T) {
	entries, err := fs.ReadDir(migrations.FS, ".")
	if err != nil {
		t.Fatalf("read embedded migrations: %v", err)
	}
	if len(entries) < 13 {
		t.Fatalf("expected at least 13 embedded migration files, got %d", len(entries))
	}
	if err := postgres.RunMigrations(context.Background(), nil, migrations.FS, nil); err != nil {
		t.Fatalf("RunMigrations(nil pool) failed: %v", err)
	}

	priv, _ := rsa.GenerateKey(rand.Reader, 2048)
	jwks := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"keys": []map[string]string{{
				"kid": "k1", "kty": "RSA", "use": "sig", "alg": "RS256",
				"n": base64.RawURLEncoding.EncodeToString(priv.N.Bytes()),
				"e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(priv.E)).Bytes()),
			}},
		})
	}))
	defer jwks.Close()

	cfg := config.Config{
		Env:            "test",
		Port:           "3001",
		ClerkIssuerURL: "https://example.clerk.accounts.dev",
		ClerkJWKSURL:   jwks.URL,
		MaxBodyBytes:   2 << 20,
	}
	log := logger.New("test", &bytes.Buffer{})
	txm := postgres.NewTxManager(nil)
	clerkClient := clerk.NewClient(cfg)
	r2Client := r2.NewClient(cfg)

	userRepo := repository.NewUserRepo(txm)
	wsRepo := repository.NewWorkspaceRepo(txm)
	webhookRepo := repository.NewWebhookEventRepo(txm)
	auditRepo := repository.NewAuditRepo(txm)
	fbRepo := repository.NewFlipbookRepo(txm)
	catRepo := repository.NewCategoryRepo(txm)
	colRepo := repository.NewCollectionRepo(txm, fbRepo)

	// Seed a legacy-like flipbook with nil optional pointer fields (CollectionID, OrgID, ThumbnailURL)
	if _, err := fbRepo.Create(context.Background(), domain.Flipbook{
		ID:         "11111111-1111-4111-8111-111111111111",
		UserID:     "user_list_test",
		Title:      "Legacy Book",
		Visibility: "private",
	}); err != nil {
		t.Fatalf("seed flipbook failed: %v", err)
	}

	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)
	wsSvc := service.NewWorkspaceService(txm, wsRepo, auditRepo)
	fbHandler := handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm)
	fbHandler.SetCategoryRepo(catRepo)

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:      handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:        handler.NewAuthHandler(authSvc),
		Webhook:     handler.NewClerkWebhookHandler(cfg, service.NewWebhookService(txm, webhookRepo, userRepo)),
		WS:          handler.NewWorkspaceHandler(cfg, wsSvc),
		Flipbook:    fbHandler,
		Platform:    handler.NewPlatformHandler(cfg, txm, fbRepo),
		Collections: handler.NewCollectionHandler(txm, colRepo),
		Categories:  handler.NewCategoryHandler(txm, catRepo),
	})

	doGet := func(path, tok string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// Personal workspace
	personalTok := signListTestJWT(priv, "user_list_test", "", "")
	if rec := doGet("/api/ebooks?mine=true", personalTok); rec.Code != http.StatusOK {
		t.Fatalf("personal /api/ebooks expected 200, got %d: %s", rec.Code, rec.Body.String())
	} else {
		var items []domain.Flipbook
		if err := json.Unmarshal(rec.Body.Bytes(), &items); err != nil {
			t.Fatalf("decode personal /api/ebooks: %v", err)
		}
		if len(items) != 1 || items[0].Title != "Legacy Book" {
			t.Fatalf("unexpected personal ebooks: %+v", items)
		}
	}
	if rec := doGet("/api/collections", personalTok); rec.Code != http.StatusOK {
		t.Fatalf("personal /api/collections expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// Organization workspace
	orgTok := signListTestJWT(priv, "user_list_test", "org_test_123", "org:admin")
	if rec := doGet("/api/ebooks?mine=true", orgTok); rec.Code != http.StatusOK {
		t.Fatalf("org /api/ebooks expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doGet("/api/collections", orgTok); rec.Code != http.StatusOK {
		t.Fatalf("org /api/collections expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
}
