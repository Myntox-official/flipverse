package http_test

import (
	"bytes"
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
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/service"
	transporthttp "flipbook/server-go/internal/transport/http"
	"flipbook/server-go/internal/transport/http/handler"
)

func TestRouterEndToEndProbesMediaAndFlipbooks(t *testing.T) {
	priv, _ := rsa.GenerateKey(rand.Reader, 2048)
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

	tmpDir := t.TempDir()
	cfg := config.Config{
		Env:            "test",
		Port:           "3001",
		ClerkIssuerURL: "https://example.clerk.accounts.dev",
		ClerkJWKSURL:   jwks.URL,
		UploadsDir:     tmpDir,
		DataDir:        tmpDir,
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
	mediaRepo := repository.NewMediaRepo(txm)
	fbRepo := repository.NewFlipbookRepo(txm, tmpDir)

	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)
	wsSvc := service.NewWorkspaceService(txm, wsRepo, auditRepo)
	storageSvc := service.NewStorageService(r2Client, mediaRepo)
	webhookSvc := service.NewWebhookService(txm, webhookRepo, userRepo)

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:   handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:     handler.NewAuthHandler(authSvc),
		Webhook:  handler.NewClerkWebhookHandler(cfg, webhookSvc),
		WS:       handler.NewWorkspaceHandler(cfg, wsSvc),
		Media:    handler.NewMediaHandler(cfg, storageSvc, wsSvc),
		Flipbook: handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm),
		Platform: handler.NewPlatformHandler(cfg, txm, fbRepo),
	})

	// Sign test JWT
	hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT", "kid": "k1"})
	pld, _ := json.Marshal(map[string]any{
		"sub":   "user_e2e",
		"iss":   "https://example.clerk.accounts.dev",
		"exp":   time.Now().Add(5 * time.Minute).Unix(),
		"email": "e2e@example.com",
	})
	in := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pld)
	sum := sha256.Sum256([]byte(in))
	sig, _ := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	tok := in + "." + base64.RawURLEncoding.EncodeToString(sig)

	// 1. Probes (/healthz, /readyz, /api/health — GET and HEAD for UptimeRobot)
	for _, p := range []string{"/healthz", "/readyz", "/api/health"} {
		for _, m := range []string{http.MethodGet, http.MethodHead} {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(m, p, nil))
			if rec.Code != http.StatusOK || rec.Header().Get("X-Request-ID") == "" {
				t.Fatalf("probe %s %s failed: status=%d reqId=%q", m, p, rec.Code, rec.Header().Get("X-Request-ID"))
			}
		}
	}

	// 2. Get workspaces (auto-creates personal workspace) -> Presign + Confirm media upload
	wsReq := httptest.NewRequest(http.MethodGet, "/api/workspaces", nil)
	wsReq.Header.Set("Authorization", "Bearer "+tok)
	wsRec := httptest.NewRecorder()
	router.ServeHTTP(wsRec, wsReq)
	if wsRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on /api/workspaces, got %d: %s", wsRec.Code, wsRec.Body.String())
	}
	var wsResp struct {
		Workspaces []struct {
			ID string `json:"id"`
		} `json:"workspaces"`
	}
	_ = json.Unmarshal(wsRec.Body.Bytes(), &wsResp)
	wsID := wsResp.Workspaces[0].ID

	presignReq := httptest.NewRequest(http.MethodPost, "/api/v1/media/presign-upload", bytes.NewBufferString(`{"workspaceId":"`+wsID+`","category":"pdfs","contentType":"application/pdf","sizeBytes":1024}`))
	presignReq.Header.Set("Authorization", "Bearer "+tok)
	presignRec := httptest.NewRecorder()
	router.ServeHTTP(presignRec, presignReq)
	if presignRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on presign-upload, got %d: %s", presignRec.Code, presignRec.Body.String())
	}
	var pResp struct {
		MediaID string `json:"mediaId"`
	}
	_ = json.Unmarshal(presignRec.Body.Bytes(), &pResp)

	confReq := httptest.NewRequest(http.MethodPost, "/api/v1/media/"+pResp.MediaID+"/confirm?workspaceId="+wsID, nil)
	confReq.Header.Set("Authorization", "Bearer "+tok)
	confRec := httptest.NewRecorder()
	router.ServeHTTP(confRec, confReq)
	if confRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on confirm upload, got %d: %s", confRec.Code, confRec.Body.String())
	}
}
