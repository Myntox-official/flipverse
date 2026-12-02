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
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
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
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/transport/http/middleware"
	"flipbook/server-go/internal/worker"
)

func signTestJWT(t *testing.T, priv *rsa.PrivateKey, sub, email string) string {
	t.Helper()
	hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT", "kid": "k1"})
	pld, _ := json.Marshal(map[string]any{
		"sub":   sub,
		"iss":   "https://example.clerk.accounts.dev",
		"exp":   time.Now().Add(5 * time.Minute).Unix(),
		"email": email,
	})
	in := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pld)
	sum := sha256.Sum256([]byte(in))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return in + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestPhase6ErrorContractsOptimisticLockingPrivacyAndPurge(t *testing.T) {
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
		Env:            "production",
		Port:           "3001",
		ClerkIssuerURL: "https://example.clerk.accounts.dev",
		ClerkJWKSURL:   jwks.URL,
		AdminUserIDs:   []string{"user_alpha"},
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
	exportRepo := repository.NewPrivacyExportRepo(txm)

	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)
	wsSvc := service.NewWorkspaceService(txm, wsRepo, auditRepo)
	storageSvc := service.NewStorageService(r2Client, mediaRepo)
	webhookSvc := service.NewWebhookService(txm, webhookRepo, userRepo)
	privacySvc := service.NewPrivacyService(exportRepo, userRepo, wsRepo, fbRepo, r2Client, log)

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:   handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:     handler.NewAuthHandler(authSvc),
		Webhook:  handler.NewClerkWebhookHandler(cfg, webhookSvc),
		WS:       handler.NewWorkspaceHandler(cfg, wsSvc),
		Media:    handler.NewMediaHandler(cfg, storageSvc, wsSvc),
		Flipbook: handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm),
		Platform: handler.NewPlatformHandler(cfg, txm, fbRepo),
		Privacy:  handler.NewPrivacyHandler(privacySvc),
	})

	tokA := signTestJWT(t, priv, "user_alpha", "alpha@example.com")
	tokB := signTestJWT(t, priv, "user_beta", "beta@example.com")

	// 1. Canonical 404 JSON envelope for unknown route
	nfRec := httptest.NewRecorder()
	router.ServeHTTP(nfRec, httptest.NewRequest(http.MethodGet, "/api/does-not-exist", nil))
	if nfRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unknown route, got %d", nfRec.Code)
	}
	var nfEnv httpx.ErrorEnvelope
	if err := json.Unmarshal(nfRec.Body.Bytes(), &nfEnv); err != nil {
		t.Fatalf("invalid error json: %v", err)
	}
	if nfEnv.Code != "RESOURCE_NOT_FOUND" || nfEnv.Status != 404 || nfEnv.RequestID == "" || nfEnv.Timestamp == "" || nfEnv.Retryable {
		t.Fatalf("unexpected 404 envelope: %+v", nfEnv)
	}

	// 2. Unauthenticated request yields AUTH_REQUIRED
	unauthRec := httptest.NewRecorder()
	router.ServeHTTP(unauthRec, httptest.NewRequest(http.MethodPost, "/api/privacy/exports", nil))
	if unauthRec.Code != http.StatusUnauthorized || !strings.Contains(unauthRec.Body.String(), "AUTH_REQUIRED") {
		t.Fatalf("expected AUTH_REQUIRED 401, got %d %s", unauthRec.Code, unauthRec.Body.String())
	}

	// 3. Invalid token signature yields AUTH_INVALID_SIGNATURE
	badAuthReq := httptest.NewRequest(http.MethodGet, "/api/privacy/exports", nil)
	badAuthReq.Header.Set("Authorization", "Bearer malformed.jwt.token")
	badAuthRec := httptest.NewRecorder()
	router.ServeHTTP(badAuthRec, badAuthReq)
	if badAuthRec.Code != http.StatusUnauthorized || !strings.Contains(badAuthRec.Body.String(), "AUTH_INVALID_SIGNATURE") {
		t.Fatalf("expected AUTH_INVALID_SIGNATURE 401, got %d %s", badAuthRec.Code, badAuthRec.Body.String())
	}

	// 4. Validation error returns canonical 422 with errors[].field & errors[].code
	valReq := httptest.NewRequest(http.MethodPost, "/api/workspaces/provision-billing", bytes.NewBufferString(`{"plan":"invalid"}`))
	valReq.Header.Set("Authorization", "Bearer "+tokA)
	valReq.Header.Set("Content-Type", "application/json")
	valRec := httptest.NewRecorder()
	router.ServeHTTP(valRec, valReq)
	if valRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422, got %d %s", valRec.Code, valRec.Body.String())
	}
	var valEnv httpx.ErrorEnvelope
	_ = json.Unmarshal(valRec.Body.Bytes(), &valEnv)
	if valEnv.Code != "VALIDATION_ERROR" || len(valEnv.Errors) == 0 || valEnv.Errors[0].Field == "" || valEnv.Errors[0].Code == "" {
		t.Fatalf("expected structured validation errors, got %+v", valEnv)
	}

	// 5. Optimistic locking (ETag + If-Match -> 409 CONFLICT_STALE_VERSION) + IDOR 404
	createReq := httptest.NewRequest(http.MethodPost, "/api/flipbooks/", bytes.NewBufferString(`{"title":"Q4 Investor Deck","visibility":"private"}`))
	createReq.Header.Set("Authorization", "Bearer "+tokA)
	createRec := httptest.NewRecorder()
	router.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create flipbook failed: %d %s", createRec.Code, createRec.Body.String())
	}
	var created domain.Flipbook
	_ = json.Unmarshal(createRec.Body.Bytes(), &created)
	if created.Version != 1 || createRec.Header().Get("ETag") != `"v1"` {
		t.Fatalf("expected version 1 and ETag v1, got ver=%d etag=%q", created.Version, createRec.Header().Get("ETag"))
	}

	// User B attempting read or update receives 404 RESOURCE_NOT_FOUND (no tenant leakage)
	idorReq := httptest.NewRequest(http.MethodGet, "/api/flipbooks/"+created.ID, nil)
	idorReq.Header.Set("Authorization", "Bearer "+tokB)
	idorRec := httptest.NewRecorder()
	router.ServeHTTP(idorRec, idorReq)
	if idorRec.Code != http.StatusNotFound || !strings.Contains(idorRec.Body.String(), "RESOURCE_NOT_FOUND") {
		t.Fatalf("expected IDOR 404 RESOURCE_NOT_FOUND, got %d %s", idorRec.Code, idorRec.Body.String())
	}

	// User A updates with If-Match: "v1" -> bumps to v2
	updReq := httptest.NewRequest(http.MethodPut, "/api/flipbooks/"+created.ID, bytes.NewBufferString(`{"title":"Q4 Revised"}`))
	updReq.Header.Set("Authorization", "Bearer "+tokA)
	updReq.Header.Set("If-Match", `"v1"`)
	updRec := httptest.NewRecorder()
	router.ServeHTTP(updRec, updReq)
	if updRec.Code != http.StatusOK || updRec.Header().Get("ETag") != `"v2"` {
		t.Fatalf("expected 200 ETag v2, got %d etag=%q body=%s", updRec.Code, updRec.Header().Get("ETag"), updRec.Body.String())
	}

	// Stale update with If-Match: "v1" yields 409 CONFLICT_STALE_VERSION with meta.currentVersion=2
	staleReq := httptest.NewRequest(http.MethodPut, "/api/flipbooks/"+created.ID, bytes.NewBufferString(`{"title":"Stale Overwrite"}`))
	staleReq.Header.Set("Authorization", "Bearer "+tokA)
	staleReq.Header.Set("If-Match", `"v1"`)
	staleRec := httptest.NewRecorder()
	router.ServeHTTP(staleRec, staleReq)
	if staleRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 CONFLICT_STALE_VERSION, got %d %s", staleRec.Code, staleRec.Body.String())
	}
	var staleEnv httpx.ErrorEnvelope
	_ = json.Unmarshal(staleRec.Body.Bytes(), &staleEnv)
	if staleEnv.Code != "CONFLICT_STALE_VERSION" || !staleEnv.Retryable {
		t.Fatalf("unexpected conflict envelope: %+v", staleEnv)
	}
	if cv, ok := staleEnv.Meta["currentVersion"].(float64); !ok || int(cv) != 2 {
		t.Fatalf("expected meta.currentVersion=2, got %+v", staleEnv.Meta)
	}

	// 6. Rate limiter headers (X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset) & 429 RATE_LIMIT_EXCEEDED
	rl := middleware.NewRateLimiter(2, time.Minute)
	limitedHandler := rl.Middleware(log)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	for i := 0; i < 3; i++ {
		rReq := httptest.NewRequest(http.MethodGet, "/limited", nil)
		rReq.RemoteAddr = "192.0.2.10:12345"
		rRec := httptest.NewRecorder()
		limitedHandler.ServeHTTP(rRec, rReq)
		if rRec.Header().Get("X-RateLimit-Limit") != "2" || rRec.Header().Get("X-RateLimit-Reset") == "" {
			t.Fatalf("missing rate limit headers on call %d", i+1)
		}
		if i < 2 && rRec.Code != http.StatusOK {
			t.Fatalf("expected 200 on call %d, got %d", i+1, rRec.Code)
		}
		if i == 2 {
			if rRec.Code != http.StatusTooManyRequests || !strings.Contains(rRec.Body.String(), "RATE_LIMIT_EXCEEDED") || rRec.Header().Get("Retry-After") == "" {
				t.Fatalf("expected 429 RATE_LIMIT_EXCEEDED + Retry-After, got %d %s", rRec.Code, rRec.Body.String())
			}
		}
	}

	// 7. Async Privacy Data Export pipeline + IDOR ownership isolation
	expReq := httptest.NewRequest(http.MethodPost, "/api/privacy/exports", nil)
	expReq.Header.Set("Authorization", "Bearer "+tokA)
	expRec := httptest.NewRecorder()
	router.ServeHTTP(expRec, expReq)
	if expRec.Code != http.StatusAccepted {
		t.Fatalf("expected 202 for privacy export, got %d %s", expRec.Code, expRec.Body.String())
	}
	var expCreateBody struct {
		Export service.PrivacyExportView `json:"export"`
	}
	_ = json.Unmarshal(expRec.Body.Bytes(), &expCreateBody)
	exportID := expCreateBody.Export.ID

	// Wait briefly for background export goroutine to finish
	var completed service.PrivacyExportView
	for i := 0; i < 20; i++ {
		getReq := httptest.NewRequest(http.MethodGet, "/api/privacy/exports/"+exportID, nil)
		getReq.Header.Set("Authorization", "Bearer "+tokA)
		getRec := httptest.NewRecorder()
		router.ServeHTTP(getRec, getReq)
		if getRec.Code != http.StatusOK {
			t.Fatalf("get export failed: %d %s", getRec.Code, getRec.Body.String())
		}
		var pollBody struct {
			Export service.PrivacyExportView `json:"export"`
		}
		_ = json.Unmarshal(getRec.Body.Bytes(), &pollBody)
		if pollBody.Export.Status == "completed" {
			completed = pollBody.Export
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if completed.Status != "completed" || completed.ChecksumSHA256 == nil || completed.DownloadURL == "" {
		t.Fatalf("privacy export did not complete with checksum + downloadUrl: %+v", completed)
	}

	// User B trying to fetch or download User A's export gets 404 RESOURCE_NOT_FOUND
	crossExpReq := httptest.NewRequest(http.MethodGet, "/api/privacy/exports/"+exportID, nil)
	crossExpReq.Header.Set("Authorization", "Bearer "+tokB)
	crossExpRec := httptest.NewRecorder()
	router.ServeHTTP(crossExpRec, crossExpReq)
	if crossExpRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for cross-user privacy export, got %d", crossExpRec.Code)
	}

	// Download payload works for owner
	dlReq := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/api/privacy/exports/%s/download", exportID), nil)
	dlReq.Header.Set("Authorization", "Bearer "+tokA)
	dlRec := httptest.NewRecorder()
	router.ServeHTTP(dlRec, dlReq)
	if dlRec.Code != http.StatusOK || !strings.Contains(dlRec.Body.String(), "flipverse.privacy-export.v1") {
		t.Fatalf("download export failed: %d %s", dlRec.Code, dlRec.Body.String())
	}

	// 8. Soft delete + CascadePurge sweep + Dead-letter recording
	delReq := httptest.NewRequest(http.MethodDelete, "/api/flipbooks/"+created.ID, nil)
	delReq.Header.Set("Authorization", "Bearer "+tokA)
	delRec := httptest.NewRecorder()
	router.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 soft delete, got %d", delRec.Code)
	}
	if _, err := fbRepo.GetByIDOrSlug(context.Background(), created.ID); err == nil {
		t.Fatalf("soft-deleted flipbook should not appear in GetByIDOrSlug")
	}

	// Dead-letter recording
	_ = webhookRepo.RecordDeadLetter(context.Background(), "clerk", "svix_dlq_1", "user.updated", map[string]any{"id": "u1"}, "simulated db error")
	dlqReq := httptest.NewRequest(http.MethodGet, "/api/webhooks/dead-letters", nil)
	dlqReq.Header.Set("Authorization", "Bearer "+tokA)
	dlqRec := httptest.NewRecorder()
	router.ServeHTTP(dlqRec, dlqReq)
	if dlqRec.Code != http.StatusOK || !strings.Contains(dlqRec.Body.String(), "svix_dlq_1") {
		t.Fatalf("expected dead letter list to contain svix_dlq_1, got %d %s", dlqRec.Code, dlqRec.Body.String())
	}

	// Cascade purge smoke check
	purgeWorker := worker.NewCascadePurge(fbRepo, exportRepo, r2Client, log)
	purgeWorker.SweepOnce(context.Background())

	// 9. Batched BulkDelete (supports ebookIds + enforces owner scoping)
	b1, _ := fbRepo.Create(context.Background(), domain.Flipbook{Title: "Batch 1", UserID: "user_alpha"})
	b2, _ := fbRepo.Create(context.Background(), domain.Flipbook{Title: "Batch 2", UserID: "user_beta"})
	bulkReq := httptest.NewRequest(http.MethodPost, "/api/flipbooks/bulk-delete", bytes.NewBufferString(fmt.Sprintf(`{"ebookIds":[%q,%q]}`, b1.ID, b2.ID)))
	bulkReq.Header.Set("Authorization", "Bearer "+tokA)
	bulkRec := httptest.NewRecorder()
	router.ServeHTTP(bulkRec, bulkReq)
	if bulkRec.Code != http.StatusOK || !strings.Contains(bulkRec.Body.String(), `"deletedCount":1`) {
		t.Fatalf("expected BulkDelete to delete only user_alpha owned item, got %d %s", bulkRec.Code, bulkRec.Body.String())
	}
}
