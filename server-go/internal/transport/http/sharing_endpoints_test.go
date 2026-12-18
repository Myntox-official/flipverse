package http_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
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
)

func TestSharingEndpointsRotateInvitesPostResolveAndCSP(t *testing.T) {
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
	colRepo := repository.NewCollectionRepo(txm, fbRepo)
	sharingRepo := repository.NewSharingRepo(txm, fbRepo, colRepo)

	now := time.Now().UTC()
	_ = userRepo.UpsertFromWebhook(context.Background(), "user_share_admin", "admin@example.com", "Admin", now)

	draftBook, _ := fbRepo.Create(context.Background(), domain.Flipbook{
		ID: "33333333-3333-4333-8333-333333333333", UserID: "user_share_admin",
		Title: "Draft Book", Visibility: "private", PublishStatus: "draft",
	})
	pubBook, _ := fbRepo.Create(context.Background(), domain.Flipbook{
		ID: "44444444-4444-4444-8444-444444444444", UserID: "user_share_admin",
		Title: "Published Book", Visibility: "public", PublishStatus: "published",
	})

	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)
	wsSvc := service.NewWorkspaceService(txm, wsRepo, auditRepo)
	fbHandler := handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm)
	sharingHandler := handler.NewSharingHandler(cfg, sharingRepo)

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:   handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:     handler.NewAuthHandler(authSvc),
		Webhook:  handler.NewClerkWebhookHandler(cfg, service.NewWebhookService(txm, webhookRepo, userRepo)),
		WS:       handler.NewWorkspaceHandler(cfg, wsSvc),
		Flipbook: fbHandler,
		Platform: handler.NewPlatformHandler(cfg, txm, fbRepo),
		Sharing:  sharingHandler,
	})

	doReq := func(method, path, tok, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		if tok != "" {
			req.Header.Set("Authorization", "Bearer "+tok)
		}
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	tok := signListTestJWT(priv, "user_share_admin", "", "")

	// 1. Draft book rejected on create
	if rec := doReq(http.MethodPost, "/api/shares", tok, `{"resourceType":"ebook","resourceId":"`+draftBook.ID+`","accessMode":"public"}`); rec.Code == http.StatusCreated {
		t.Fatalf("expected draft book share to fail validation")
	}

	// 2. Create passcode + embed-locked link
	rec := doReq(http.MethodPost, "/api/shares", tok, `{
		"resourceType":"ebook","resourceId":"`+pubBook.ID+`",
		"label":"Client Review","accessMode":"passcode","passcode":"secret123",
		"allowDownload":false,"allowPrint":true,"allowEmbed":true,
		"allowedEmbedOrigins":["https://docs.flipverse.app"]
	}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create link expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var createOut struct {
		ShareLink domain.ShareLink `json:"shareLink"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &createOut)

	// 3. POST /api/public/shares/{token}/resolve without passcode -> 401 PASSCODE_REQUIRED
	missingPassRes := doReq(http.MethodPost, "/api/public/shares/"+createOut.ShareLink.Token+"/resolve", "", `{}`)
	if missingPassRes.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 PASSCODE_REQUIRED, got %d: %s", missingPassRes.Code, missingPassRes.Body.String())
	}

	// 4. POST /api/public/shares/{token}/resolve with passcode + CSP frame-ancestors + no X-Frame-Options + no-store
	pubRes := doReq(http.MethodPost, "/api/public/shares/"+createOut.ShareLink.Token+"/resolve", "", `{"passcode":"secret123"}`)
	if pubRes.Code != http.StatusOK {
		t.Fatalf("resolve post expected 200, got %d: %s", pubRes.Code, pubRes.Body.String())
	}
	if csp := pubRes.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "https://docs.flipverse.app") {
		t.Fatalf("expected CSP frame-ancestors with allowed origin, got %q", csp)
	}
	if xfo := pubRes.Header().Get("X-Frame-Options"); xfo != "" {
		t.Fatalf("expected X-Frame-Options cleared when allowEmbed=true, got %q", xfo)
	}
	if cc := pubRes.Header().Get("Cache-Control"); !strings.Contains(cc, "no-store") {
		t.Fatalf("expected private, no-store on passcode link, got %q", cc)
	}
	if strings.Contains(pubRes.Body.String(), "allowedEmails") || strings.Contains(pubRes.Body.String(), "user_share_admin") {
		t.Fatalf("expected zero owner PII or invite list in public resolve response: %s", pubRes.Body.String())
	}

	// 5. GET /api/shares returns shareLinks + shareQuota
	listRec := doReq(http.MethodGet, "/api/shares?resourceType=ebook&resourceId="+pubBook.ID, tok, "")
	if listRec.Code != http.StatusOK || !strings.Contains(listRec.Body.String(), `"shareQuota"`) {
		t.Fatalf("expected GET /api/shares with shareQuota, got %d: %s", listRec.Code, listRec.Body.String())
	}

	// 6. Add/Remove invitee without burning quota, Rotate token, and Delete link
	invRec := doReq(http.MethodPost, "/api/shares/"+createOut.ShareLink.ID+"/invites", tok, `{"email":"reader@flipverse.app"}`)
	if invRec.Code != http.StatusOK {
		t.Fatalf("add invite expected 200, got %d: %s", invRec.Code, invRec.Body.String())
	}
	rotRec := doReq(http.MethodPost, "/api/shares/"+createOut.ShareLink.ID+"/rotate", tok, "")
	if rotRec.Code != http.StatusOK {
		t.Fatalf("rotate expected 200, got %d: %s", rotRec.Code, rotRec.Body.String())
	}
	var rotOut struct {
		ShareLink domain.ShareLink `json:"shareLink"`
	}
	_ = json.Unmarshal(rotRec.Body.Bytes(), &rotOut)
	if rotOut.ShareLink.Token == "" || rotOut.ShareLink.Token == createOut.ShareLink.Token {
		t.Fatalf("expected token rotation to produce a new token")
	}

	// 7. Passcode rate limiting (5 failures -> 429 on 6th attempt)
	for i := 0; i < 5; i++ {
		badRec := doReq(http.MethodPost, "/api/public/shares/"+rotOut.ShareLink.Token+"/resolve", "", `{"passcode":"wrongpass"}`)
		if badRec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d expected 401 INVALID_PASSCODE, got %d: %s", i+1, badRec.Code, badRec.Body.String())
		}
	}
	rlRec := doReq(http.MethodPost, "/api/public/shares/"+rotOut.ShareLink.Token+"/resolve", "", `{"passcode":"wrongpass"}`)
	if rlRec.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 RATE_LIMITED on 6th bad passcode, got %d: %s", rlRec.Code, rlRec.Body.String())
	}

	delRec := doReq(http.MethodDelete, "/api/shares/"+createOut.ShareLink.ID, tok, "")
	if delRec.Code != http.StatusOK {
		t.Fatalf("delete share expected 200, got %d: %s", delRec.Code, delRec.Body.String())
	}
	goneRec := doReq(http.MethodPost, "/api/public/shares/"+rotOut.ShareLink.Token+"/resolve", "", `{}`)
	if goneRec.Code != http.StatusGone || !strings.Contains(goneRec.Body.String(), `"LINK_EXPIRED"`) {
		t.Fatalf("expected 410 LINK_EXPIRED after revoke, got %d: %s", goneRec.Code, goneRec.Body.String())
	}
}

func TestConcurrentPublishSettingsAndSharesRace(t *testing.T) {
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
	colRepo := repository.NewCollectionRepo(txm, fbRepo)
	sharingRepo := repository.NewSharingRepo(txm, fbRepo, colRepo)

	_ = userRepo.UpsertFromWebhook(context.Background(), "user_race_owner", "owner@example.com", "Owner", time.Now().UTC())
	book, _ := fbRepo.Create(context.Background(), domain.Flipbook{
		ID:            "55555555-5555-4555-8555-555555555555",
		UserID:        "user_race_owner",
		Title:         "Concurrent Book",
		Visibility:    "unlisted",
		PublishStatus: "published",
		Pages:         []any{map[string]any{"pageNumber": 1, "imageUrl": "https://cdn.example/p1.webp"}},
	})

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:   handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:     handler.NewAuthHandler(service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)),
		Webhook:  handler.NewClerkWebhookHandler(cfg, service.NewWebhookService(txm, webhookRepo, userRepo)),
		WS:       handler.NewWorkspaceHandler(cfg, service.NewWorkspaceService(txm, wsRepo, auditRepo)),
		Flipbook: handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm),
		Platform: handler.NewPlatformHandler(cfg, txm, fbRepo),
		Sharing:  handler.NewSharingHandler(cfg, sharingRepo),
	})

	tok := signListTestJWT(priv, "user_race_owner", "", "")
	const workers = 10
	var wg sync.WaitGroup
	errs := make(chan string, workers*2)

	for i := 0; i < workers; i++ {
		wg.Add(2)
		go func(idx int) {
			defer wg.Done()
			payload := fmt.Sprintf(`{"visibility":"unlisted","publishStatus":"published","allowDownload":%t,"title":"Concurrent Book %d"}`, idx%2 == 0, idx)
			req := httptest.NewRequest(http.MethodPatch, "/api/ebooks/"+book.ID+"/publish-settings", bytes.NewBufferString(payload))
			req.Header.Set("Authorization", "Bearer "+tok)
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				errs <- fmt.Sprintf("patch status=%d body=%s", rec.Code, rec.Body.String())
			}
		}(i)
		go func() {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodGet, "/api/shares?resourceType=ebook&resourceId="+book.ID, nil)
			req.Header.Set("Authorization", "Bearer "+tok)
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				errs <- fmt.Sprintf("shares status=%d body=%s", rec.Code, rec.Body.String())
			}
		}()
	}
	wg.Wait()
	close(errs)
	for msg := range errs {
		t.Fatal(msg)
	}

	finalBook, err := fbRepo.GetByIDOrSlug(context.Background(), book.ID)
	if err != nil {
		t.Fatalf("GetByIDOrSlug: %v", err)
	}
	if len(finalBook.Pages) != 1 {
		t.Fatalf("expected Pages preserved after PatchPublishSettings, got %+v", finalBook.Pages)
	}
	nav, ok := finalBook.Settings["navigation"].(map[string]any)
	if !ok || nav == nil {
		t.Fatalf("expected Settings.navigation initialized after PatchPublishSettings, got %+v", finalBook.Settings)
	}
}

func TestCreateShareLink_EmptyAllowedEmailsNonNil(t *testing.T) {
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
	fbRepo := repository.NewFlipbookRepo(txm)
	colRepo := repository.NewCollectionRepo(txm, fbRepo)
	sharingRepo := repository.NewSharingRepo(txm, fbRepo, colRepo)
	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)

	ownerID := "user_empty_emails"
	if err := userRepo.UpsertFromWebhook(context.Background(), ownerID, "owner@example.com", "Owner", time.Now().UTC()); err != nil {
		t.Fatalf("seed owner: %v", err)
	}
	book, err := fbRepo.Create(context.Background(), domain.Flipbook{
		ID:            "22222222-2222-4222-8222-222222222222",
		UserID:        ownerID,
		Title:         "Public Share Test",
		Visibility:    "unlisted",
		PublishStatus: "published",
	})
	if err != nil {
		t.Fatalf("seed book: %v", err)
	}

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:   handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:     handler.NewAuthHandler(authSvc),
		Flipbook: handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm),
		Platform: handler.NewPlatformHandler(cfg, txm, fbRepo),
		Sharing:  handler.NewSharingHandler(cfg, sharingRepo),
	})

	tok := signListTestJWT(priv, ownerID, "", "")
	req := httptest.NewRequest(http.MethodPost, "/api/shares", bytes.NewBufferString(`{"resourceType":"ebook","resourceId":"`+book.ID+`","accessMode":"public"}`))
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 Created, got %d body=%s", rec.Code, rec.Body.String())
	}
	var resp struct {
		ShareLink domain.ShareLink `json:"shareLink"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(resp.ShareLink.AllowedEmails) != 0 {
		t.Fatalf("expected 0 AllowedEmails, got %v", resp.ShareLink.AllowedEmails)
	}
	directLink, err := sharingRepo.Create(context.Background(), repository.CreateShareInput{
		UserID:       ownerID,
		ResourceType: domain.ShareResourceEbook,
		ResourceID:   book.ID,
		AccessMode:   domain.ShareAccessPublic,
	})
	if err != nil {
		t.Fatalf("direct sharingRepo.Create: %v", err)
	}
	if directLink.AllowedEmails == nil {
		t.Fatalf("expected sharingRepo.Create to normalize AllowedEmails to non-nil empty slice")
	}
	if directLink.AllowedEmbedOrigins == nil {
		t.Fatalf("expected sharingRepo.Create to normalize AllowedEmbedOrigins to non-nil empty slice")
	}
}
