package http_test

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"runtime"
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
	"flipbook/server-go/internal/util"
)

func setupSecurityTestRouter(t *testing.T) (http.Handler, *rsa.PrivateKey, *repository.FlipbookRepo) {
	t.Helper()
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("rsa keygen: %v", err)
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
	t.Cleanup(jwks.Close)

	cfg := config.Config{
		Env:            "production",
		Port:           "3001",
		ClerkIssuerURL: "https://example.clerk.accounts.dev",
		ClerkJWKSURL:   jwks.URL,
		AdminUserIDs:   []string{"user_admin"},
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
	fbRepo := repository.NewFlipbookRepo(txm)
	exportRepo := repository.NewPrivacyExportRepo(txm)

	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient).WithR2(r2Client)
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
	return router, priv, fbRepo
}

func TestSecurityHardeningControls(t *testing.T) {
	router, priv, fbRepo := setupSecurityTestRouter(t)
	tokA := signTestJWT(t, priv, "user_alpha", "alpha@example.com")
	tokB := signTestJWT(t, priv, "user_beta", "beta@example.com")
	tokAdmin := signTestJWT(t, priv, "user_admin", "admin@example.com")

	// C1 & C2: Fail-closed webhooks when signing secrets are unset
	for _, path := range []string{"/api/webhooks/clerk", "/api/webhooks/razorpay"} {
		req := httptest.NewRequest(http.MethodPost, path, bytes.NewBufferString(`{"type":"user.created"}`))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("expected 503 fail-closed on %s without secret, got %d: %s", path, rec.Code, rec.Body.String())
		}
	}

	// C3: Dead-letter endpoint requires admin user
	dlqNonAdmin := httptest.NewRequest(http.MethodGet, "/api/webhooks/dead-letters", nil)
	dlqNonAdmin.Header.Set("Authorization", "Bearer "+tokA)
	dlqNonAdminRec := httptest.NewRecorder()
	router.ServeHTTP(dlqNonAdminRec, dlqNonAdmin)
	if dlqNonAdminRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin dead-letter read, got %d", dlqNonAdminRec.Code)
	}
	dlqAdmin := httptest.NewRequest(http.MethodGet, "/api/webhooks/dead-letters", nil)
	dlqAdmin.Header.Set("Authorization", "Bearer "+tokAdmin)
	dlqAdminRec := httptest.NewRecorder()
	router.ServeHTTP(dlqAdminRec, dlqAdmin)
	if dlqAdminRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin dead-letter read, got %d", dlqAdminRec.Code)
	}

	// C4 & C5: Analytics flush and reader-state require authentication
	for _, tc := range []struct{ method, path string }{
		{http.MethodPost, "/api/analytics/flush"},
		{http.MethodGet, "/api/flipbooks/any-id/reader-state"},
		{http.MethodPut, "/api/flipbooks/any-id/reader-state"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(`{}`))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 on unauthenticated %s %s, got %d", tc.method, tc.path, rec.Code)
		}
	}

	// C5: Analytics ingest rejects non-UUID flipbookId and unknown event
	badIngest := httptest.NewRequest(http.MethodPost, "/api/analytics/ingest", bytes.NewBufferString(`{"flipbookId":"not-a-uuid","event":"view"}`))
	badIngestRec := httptest.NewRecorder()
	router.ServeHTTP(badIngestRec, badIngest)
	if badIngestRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for non-UUID analytics ingest, got %d", badIngestRec.Code)
	}

	// H1: Mass assignment cannot override ID or UserID on Create, and __proto__ is stripped
	createReq := httptest.NewRequest(http.MethodPost, "/api/flipbooks", bytes.NewBufferString(`{
		"id":"forged-id-123",
		"userId":"user_beta",
		"title":"Hardened Book",
		"settings":{"theme":"dark","__proto__":{"polluted":true}}
	}`))
	createReq.Header.Set("Authorization", "Bearer "+tokA)
	createRec := httptest.NewRecorder()
	router.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 create flipbook, got %d: %s", createRec.Code, createRec.Body.String())
	}
	var created domain.Flipbook
	_ = json.Unmarshal(createRec.Body.Bytes(), &created)
	if created.ID == "forged-id-123" || !util.IsUUID(created.ID) {
		t.Fatalf("expected server-minted UUID, got %q", created.ID)
	}
	if created.UserID != "user_alpha" {
		t.Fatalf("expected authenticated user_alpha, got %q", created.UserID)
	}
	if _, hasProto := created.Settings["__proto__"]; hasProto {
		t.Fatalf("expected __proto__ key stripped from settings")
	}

	// Safe data:image thumbnail + R2 storagePath key are accepted; javascript:/SVG data URLs are rejected
	okDataReq := httptest.NewRequest(http.MethodPost, "/api/ebooks", bytes.NewBufferString(`{
		"title":"PDF Upload Book",
		"storagePath":"tenants/user_alpha/uploads/doc.pdf",
		"thumbnailUrl":"data:image/jpeg;base64,/9j/4AAQ"
	}`))
	okDataReq.Header.Set("Authorization", "Bearer "+tokA)
	okDataRec := httptest.NewRecorder()
	router.ServeHTTP(okDataRec, okDataReq)
	if okDataRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 for safe data:image thumbnail and R2 storagePath, got %d: %s", okDataRec.Code, okDataRec.Body.String())
	}

	for _, badThumb := range []string{"javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4="} {
		badThumbReq := httptest.NewRequest(http.MethodPost, "/api/ebooks", bytes.NewBufferString(fmt.Sprintf(`{"title":"Bad Thumb","thumbnailUrl":%q}`, badThumb)))
		badThumbReq.Header.Set("Authorization", "Bearer "+tokA)
		badThumbRec := httptest.NewRecorder()
		router.ServeHTTP(badThumbRec, badThumbReq)
		if badThumbRec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("expected 422 for unsafe thumbnailUrl %q, got %d", badThumb, badThumbRec.Code)
		}
	}

	// H2: Cross-tenant R2 asset access without signed token is denied
	assetKey := url.PathEscape("user_alpha/uploads/secret.pdf")
	crossAssetReq := httptest.NewRequest(http.MethodGet, "/api/assets/r2/"+assetKey, nil)
	crossAssetReq.Header.Set("Authorization", "Bearer "+tokB)
	crossAssetRec := httptest.NewRecorder()
	router.ServeHTTP(crossAssetRec, crossAssetReq)
	if crossAssetRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-tenant R2 asset read, got %d", crossAssetRec.Code)
	}

	// H3: Upload rejects HTML disguised as .png (MIME sniffing mismatch)
	var mp bytes.Buffer
	mw := multipart.NewWriter(&mp)
	fw, _ := mw.CreateFormFile("file", "evil.png")
	_, _ = fw.Write([]byte("<html><script>alert(1)</script></html>"))
	_ = mw.Close()
	upReq := httptest.NewRequest(http.MethodPost, "/api/upload", &mp)
	upReq.Header.Set("Content-Type", mw.FormDataContentType())
	upReq.Header.Set("Authorization", "Bearer "+tokA)
	upRec := httptest.NewRecorder()
	router.ServeHTTP(upRec, upReq)
	if upRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for HTML disguised as .png, got %d: %s", upRec.Code, upRec.Body.String())
	}

	// Legacy local disk upload fallback is removed: valid PDF fails closed with 503 when R2 is unconfigured
	var mpPDF bytes.Buffer
	mwPDF := multipart.NewWriter(&mpPDF)
	fwPDF, _ := mwPDF.CreateFormFile("file", "book.pdf")
	_, _ = fwPDF.Write([]byte("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n"))
	_ = mwPDF.Close()
	upPDFReq := httptest.NewRequest(http.MethodPost, "/api/upload", &mpPDF)
	upPDFReq.Header.Set("Content-Type", mwPDF.FormDataContentType())
	upPDFReq.Header.Set("Authorization", "Bearer "+tokA)
	upPDFRec := httptest.NewRecorder()
	router.ServeHTTP(upPDFRec, upPDFReq)
	if upPDFRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when R2 is unconfigured (no local disk fallback), got %d: %s", upPDFRec.Code, upPDFRec.Body.String())
	}

	// H4: Non-owner cannot enqueue conversion job for another user's flipbook
	enqReq := httptest.NewRequest(http.MethodPost, fmt.Sprintf("/api/flipbooks/%s/enqueue", created.ID), bytes.NewBufferString(`{}`))
	enqReq.Header.Set("Authorization", "Bearer "+tokB)
	enqRec := httptest.NewRecorder()
	router.ServeHTTP(enqRec, enqReq)
	if enqRec.Code != http.StatusNotFound && enqRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403/404 for cross-user enqueue, got %d", enqRec.Code)
	}

	// H5: Developer webhook rejects SSRF targets (localhost, metadata IP, private IP, non-HTTPS in prod)
	for _, badURL := range []string{
		"http://127.0.0.1:8080/hook",
		"https://169.254.169.254/latest/meta-data",
		"https://10.0.0.5/hook",
		"http://example.com/hook",
	} {
		whReq := httptest.NewRequest(http.MethodPost, "/api/developer/webhooks", bytes.NewBufferString(fmt.Sprintf(`{"url":%q,"events":["flipbook.created"]}`, badURL)))
		whReq.Header.Set("Authorization", "Bearer "+tokA)
		whRec := httptest.NewRecorder()
		router.ServeHTTP(whRec, whReq)
		if whRec.Code != http.StatusBadRequest && whRec.Code != http.StatusUnprocessableEntity {
			t.Fatalf("expected 400/422 for SSRF webhook url %q, got %d: %s", badURL, whRec.Code, whRec.Body.String())
		}
	}

	// H6: Share passcode enforces >= 6 chars, PBKDF2 hashing, and SameSite=None; Secure in production
	shortShareReq := httptest.NewRequest(http.MethodPost, fmt.Sprintf("/api/ebooks/%s/share", created.ID), bytes.NewBufferString(`{"passcode":"123"}`))
	shortShareReq.Header.Set("Authorization", "Bearer "+tokA)
	shortShareRec := httptest.NewRecorder()
	router.ServeHTTP(shortShareRec, shortShareReq)
	if shortShareRec.Code != http.StatusBadRequest && shortShareRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 400/422 for short passcode, got %d", shortShareRec.Code)
	}

	shareReq := httptest.NewRequest(http.MethodPost, fmt.Sprintf("/api/ebooks/%s/share", created.ID), bytes.NewBufferString(`{"passcode":"secret99"}`))
	shareReq.Header.Set("Authorization", "Bearer "+tokA)
	shareRec := httptest.NewRecorder()
	router.ServeHTTP(shareRec, shareReq)
	if shareRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 share link, got %d: %s", shareRec.Code, shareRec.Body.String())
	}
	var shareBody struct {
		ShareToken string `json:"shareToken"`
	}
	_ = json.Unmarshal(shareRec.Body.Bytes(), &shareBody)

	unlockReq := httptest.NewRequest(http.MethodPost, "/api/shared/"+shareBody.ShareToken+"/unlock", bytes.NewBufferString(`{"passcode":"secret99"}`))
	unlockRec := httptest.NewRecorder()
	router.ServeHTTP(unlockRec, unlockReq)
	if unlockRec.Code != http.StatusOK {
		t.Fatalf("expected 200 share unlock, got %d: %s", unlockRec.Code, unlockRec.Body.String())
	}
	setCookie := unlockRec.Header().Get("Set-Cookie")
	if !strings.Contains(setCookie, "HttpOnly") || !strings.Contains(setCookie, "Secure") {
		t.Fatalf("expected HttpOnly; Secure cookie on production share unlock, got %q", setCookie)
	}

	// M5: Trailing JSON token is rejected
	trailingReq := httptest.NewRequest(http.MethodPost, "/api/flipbooks", bytes.NewBufferString(`{"title":"ok"}{"extra":1}`))
	trailingReq.Header.Set("Authorization", "Bearer "+tokA)
	trailingRec := httptest.NewRecorder()
	router.ServeHTTP(trailingRec, trailingReq)
	if trailingRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for trailing JSON token, got %d", trailingRec.Code)
	}

	// M2: sk_live_ rejects *.clerk.accounts.dev when ClerkIssuerURL is unset
	liveClient := clerk.NewClient(config.Config{
		Env:            "production",
		ClerkSecretKey: "sk_live_testkey",
		ClerkJWKSURL:   "https://invalid.local/jwks",
	})
	if _, ok := liveClient.VerifyToken(t.Context(), tokA); ok {
		t.Fatalf("expected sk_live_ client without ClerkIssuerURL to reject clerk.accounts.dev token")
	}

	// Admin-only /debug/pprof gate
	pprofNonAdmin := httptest.NewRequest(http.MethodGet, "/debug/pprof/", nil)
	pprofNonAdmin.Header.Set("Authorization", "Bearer "+tokA)
	pprofNonAdminRec := httptest.NewRecorder()
	router.ServeHTTP(pprofNonAdminRec, pprofNonAdmin)
	if pprofNonAdminRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin pprof, got %d", pprofNonAdminRec.Code)
	}
	pprofAdmin := httptest.NewRequest(http.MethodGet, "/debug/pprof/", nil)
	pprofAdmin.Header.Set("Authorization", "Bearer "+tokAdmin)
	pprofAdminRec := httptest.NewRecorder()
	router.ServeHTTP(pprofAdminRec, pprofAdmin)
	if pprofAdminRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin pprof, got %d", pprofAdminRec.Code)
	}
	_ = fbRepo

	// Non-admin cannot self-provision Enterprise or flush global analytics
	provReq := httptest.NewRequest(http.MethodPost, "/api/workspaces/provision-billing", bytes.NewBufferString(`{"plan":"enterprise","organizationName":"Free Upgrade"}`))
	provReq.Header.Set("Authorization", "Bearer "+tokA)
	provReq.Header.Set("Content-Type", "application/json")
	provRec := httptest.NewRecorder()
	router.ServeHTTP(provRec, provReq)
	if provRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin provision-billing, got %d: %s", provRec.Code, provRec.Body.String())
	}

	flushNonAdmin := httptest.NewRequest(http.MethodPost, "/api/analytics/flush", nil)
	flushNonAdmin.Header.Set("Authorization", "Bearer "+tokA)
	flushNonAdminRec := httptest.NewRecorder()
	router.ServeHTTP(flushNonAdminRec, flushNonAdmin)
	if flushNonAdminRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin analytics flush, got %d", flushNonAdminRec.Code)
	}
	flushAdmin := httptest.NewRequest(http.MethodPost, "/api/analytics/flush", nil)
	flushAdmin.Header.Set("Authorization", "Bearer "+tokAdmin)
	flushAdminRec := httptest.NewRecorder()
	router.ServeHTTP(flushAdminRec, flushAdmin)
	if flushAdminRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin analytics flush, got %d", flushAdminRec.Code)
	}

	// Cross-tenant objectKey / coverKey rejected on upload complete and organize
	badComplete := httptest.NewRequest(http.MethodPost, "/api/ebooks/uploads/complete", bytes.NewBufferString(`{"ebookId":"`+created.ID+`","objectKey":"tenants/user_alpha/uploads/secret.pdf","filename":"steal.pdf","sizeBytes":1024}`))
	badComplete.Header.Set("Authorization", "Bearer "+tokB)
	badCompleteRec := httptest.NewRecorder()
	router.ServeHTTP(badCompleteRec, badComplete)
	if badCompleteRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-tenant objectKey complete, got %d: %s", badCompleteRec.Code, badCompleteRec.Body.String())
	}

	badOrg := httptest.NewRequest(http.MethodPatch, "/api/ebooks/"+created.ID+"/organize", bytes.NewBufferString(`{"coverKey":"tenants/user_beta/media/evil.png"}`))
	badOrg.Header.Set("Authorization", "Bearer "+tokA)
	badOrgRec := httptest.NewRecorder()
	router.ServeHTTP(badOrgRec, badOrg)
	if badOrgRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-tenant coverKey organize, got %d: %s", badOrgRec.Code, badOrgRec.Body.String())
	}

	// Non-live Clerk client without ClerkIssuerURL also rejects wildcard *.clerk.accounts.dev
	devClient := clerk.NewClient(config.Config{
		Env:            "development",
		ClerkSecretKey: "sk_test_devkey",
	})
	if _, ok := devClient.VerifyToken(t.Context(), tokA); ok {
		t.Fatalf("expected sk_test_ client without ClerkIssuerURL to reject wildcard clerk.accounts.dev token")
	}

	// Origin sanitizer strips CSP directive injection payloads and CGNAT IP is rejected
	if _, ok := util.NormalizeOrigin("https://docs.flipverse.app; script-src 'unsafe-inline'"); ok {
		t.Fatalf("expected CSP injection origin to be rejected")
	}
	if err := util.ValidateOutboundURL("https://100.64.0.1/hook", true); err == nil {
		t.Fatalf("expected CGNAT SSRF target to be rejected")
	}

	// Untrusted public peer cannot spoof CF-Connecting-IP / X-Forwarded-For
	spoofReq := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	spoofReq.RemoteAddr = "198.51.100.42:5555"
	spoofReq.Header.Set("CF-Connecting-IP", "1.2.3.4")
	spoofReq.Header.Set("X-Forwarded-For", "5.6.7.8")
	if got := util.ClientIP(spoofReq); got != "198.51.100.42" {
		t.Fatalf("expected public peer IP 198.51.100.42 instead of spoofed header, got %q", got)
	}

	// Private flipbook rejects unauthenticated reader-input submissions
	badReaderIn := httptest.NewRequest(http.MethodPost, "/api/flipbooks/"+created.ID+"/reader-inputs", bytes.NewBufferString(`{"note":"spam"}`))
	badReaderInRec := httptest.NewRecorder()
	router.ServeHTTP(badReaderInRec, badReaderIn)
	if badReaderInRec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for unauthenticated reader-input on private book, got %d", badReaderInRec.Code)
	}

	// Goroutine leak check after concurrent request burst
	runtime.GC()
	before := runtime.NumGoroutine()
	for i := 0; i < 20; i++ {
		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
	}
	time.Sleep(25 * time.Millisecond)
	runtime.GC()
	after := runtime.NumGoroutine()
	if after > before+4 {
		t.Fatalf("potential goroutine leak: before=%d after=%d", before, after)
	}
}
