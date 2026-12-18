package http_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/media"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/service"
	transporthttp "flipbook/server-go/internal/transport/http"
	"flipbook/server-go/internal/transport/http/handler"
)

func TestMediaVaultMagicBytes(t *testing.T) {
	cases := []struct {
		name string
		kind string
		hdr  []byte
		want bool
	}{
		{"valid png", media.KindLogo, []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00}, true},
		{"valid jpeg", media.KindBackground, []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10}, true},
		{"valid mp3 id3", media.KindAudio, []byte("ID3\x03\x00\x00\x00"), true},
		{"spoofed html as png", media.KindLogo, []byte("<html><script>alert(1)</script></html>"), false},
		{"spoofed exe as mp3", media.KindAudio, []byte("MZ\x90\x00\x03\x00\x00\x00"), false},
		{"svg script blocked", media.KindLogo, []byte("<svg onload=alert(1)>"), false},
	}
	for _, tc := range cases {
		_, ok := media.VerifyMagicBytes(tc.kind, tc.hdr)
		if ok != tc.want {
			t.Fatalf("%s: got %v, want %v", tc.name, ok, tc.want)
		}
	}
}

func TestMediaVaultRBACAndEditorConfigAndShareIntersection(t *testing.T) {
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
	mvRepo := repository.NewMediaVaultRepo(txm)

	// Seed users with distinct roles
	now := time.Now().UTC()
	_ = userRepo.UpsertFromWebhook(context.Background(), "user_owner", "owner@example.com", "Owner", now)
	_ = userRepo.UpsertFromWebhook(context.Background(), "user_viewer", "viewer@example.com", "Viewer", now)
	_ = userRepo.UpsertFromWebhook(context.Background(), "user_suspended", "susp@example.com", "Suspended", now)
	_ = userRepo.SuspendUser(context.Background(), "user_suspended")

	fb, _ := fbRepo.Create(context.Background(), domain.Flipbook{
		ID:            "22222222-2222-4222-8222-222222222222",
		UserID:        "user_owner",
		Title:         "Physics Handbook",
		Visibility:    "public",
		PublishStatus: "published",
		Pages:         []any{map[string]any{"pageNumber": 1}, map[string]any{"pageNumber": 2}, map[string]any{"pageNumber": 3}},
	})

	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)
	wsSvc := service.NewWorkspaceService(txm, wsRepo, auditRepo)
	mvHandler := handler.NewMediaVaultHandler(cfg, txm, r2Client, mvRepo, authSvc)
	fbHandler := handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm)
	fbHandler.SetMediaVault(mvHandler)
	platHandler := handler.NewPlatformHandler(cfg, txm, fbRepo)
	platHandler.SetMediaVault(mvHandler)
	colRepo := repository.NewCollectionRepo(txm, fbRepo)
	sharingRepo := repository.NewSharingRepo(txm, fbRepo, colRepo)
	sharingHandler := handler.NewSharingHandler(cfg, sharingRepo)
	sharingHandler.SetMediaVault(mvHandler)

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:     handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:       handler.NewAuthHandler(authSvc),
		Webhook:    handler.NewClerkWebhookHandler(cfg, service.NewWebhookService(txm, webhookRepo, userRepo)),
		WS:         handler.NewWorkspaceHandler(cfg, wsSvc),
		MediaVault: mvHandler,
		Flipbook:   fbHandler,
		Platform:   platHandler,
		Sharing:    sharingHandler,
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

	ownerTok := signListTestJWT(priv, "user_owner", "", "")
	viewerTok := signListTestJWT(priv, "user_viewer", "org_test_1", "org:viewer")
	suspTok := signListTestJWT(priv, "user_suspended", "", "")

	// 1. Suspended & Viewer RBAC checks on Media Vault
	if rec := doReq(http.MethodPost, "/api/media/presign", suspTok, `{"assetKind":"logo","filename":"logo.png","mimeType":"image/png","sizeBytes":1024}`); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for suspended user, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/media/presign", viewerTok, `{"assetKind":"logo","filename":"logo.png","mimeType":"image/png","sizeBytes":1024}`); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for viewer user, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Size limit & SVG rejection
	if rec := doReq(http.MethodPost, "/api/media/presign", ownerTok, `{"assetKind":"logo","filename":"big.png","mimeType":"image/png","sizeBytes":5000000}`); rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for >2MB logo, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/media/presign", ownerTok, `{"assetKind":"logo","filename":"xss.svg","mimeType":"image/svg+xml","sizeBytes":512}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for svg, got %d: %s", rec.Code, rec.Body.String())
	}

	// 3. Valid presign + complete + list + anti-IDOR delete
	presignRec := doReq(http.MethodPost, "/api/media/presign", ownerTok, `{"assetKind":"logo","filename":"brand.png","mimeType":"image/png","sizeBytes":1024}`)
	if presignRec.Code != http.StatusOK {
		t.Fatalf("expected 200 presign, got %d: %s", presignRec.Code, presignRec.Body.String())
	}
	var presignOut struct {
		R2Key string `json:"r2Key"`
	}
	_ = json.Unmarshal(presignRec.Body.Bytes(), &presignOut)

	compBody, _ := json.Marshal(map[string]any{
		"assetKind": "logo", "r2Key": presignOut.R2Key, "filename": "brand.png", "mimeType": "image/png", "sizeBytes": 1024,
	})
	compRec := doReq(http.MethodPost, "/api/media/complete", ownerTok, string(compBody))
	if compRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 complete, got %d: %s", compRec.Code, compRec.Body.String())
	}
	var compOut struct {
		Asset repository.MediaAsset `json:"asset"`
	}
	_ = json.Unmarshal(compRec.Body.Bytes(), &compOut)

	// Viewer cannot delete owner's asset
	if rec := doReq(http.MethodDelete, "/api/media/"+compOut.Asset.ID, viewerTok, ""); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on cross-user delete, got %d", rec.Code)
	}

	// 4. PATCH /api/ebooks/{id}/editor-config validation
	if rec := doReq(http.MethodPatch, "/api/ebooks/"+fb.ID+"/editor-config", ownerTok, `{"logo":{"linkUrl":"javascript:alert(1)"}}`); rec.Code == http.StatusOK {
		t.Fatalf("expected validation error for javascript: linkUrl")
	}
	if rec := doReq(http.MethodPatch, "/api/ebooks/"+fb.ID+"/editor-config", ownerTok, `{"toc":[{"id":"1","title":"Ch 1","pageNumber":99,"level":0}]}`); rec.Code == http.StatusOK {
		t.Fatalf("expected validation error for out-of-range toc pageNumber")
	}

	validCfg := `{
		"titleCard":{"showFloatingTitleCard":true,"title":"Physics Handbook","subtitle":"Edition 2","alignment":"center","cardBackdrop":true},
		"pageEffect":{"mode":"hardcover_3d","flipSpeedMs":640,"pageTurnSound":true,"hardcoverSpine":true,"readingDirection":"ltr","paperHardness":"stiff","paperFinish":"glossy"},
		"background":{"type":"solid","color":"#EDF1F5","blurPx":0,"overlayOpacity":0},
		"logo":{"enabled":true,"assetId":"` + compOut.Asset.ID + `","position":"top-left","size":"md","linkUrl":"https://flipverse.app"},
		"controls":{"showZoom":true,"showThumbnails":true,"showFullscreen":true,"showToc":true,"showPageNumbers":true,"showDownload":true,"showPrint":true,"showShare":true,"showAudioToggle":true,"autoHideToolbar":false},
		"toc":[{"id":"t1","title":"Chapter 1","pageNumber":1,"level":0}],
		"backgroundAudio":{"enabled":false,"volume":0.6,"loop":true,"autoplayOnInteraction":false}
	}`
	if rec := doReq(http.MethodPatch, "/api/ebooks/"+fb.ID+"/editor-config", ownerTok, validCfg); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 editor-config, got %d: %s", rec.Code, rec.Body.String())
	}

	// 5. Public share intersection: shareLink allowDownload=false overrides editorConfig controls.showDownload=true
	shareCreate := doReq(http.MethodPost, "/api/shares", ownerTok, `{"resourceType":"ebook","resourceId":"`+fb.ID+`","label":"Class Link","allowDownload":false,"allowPrint":true}`)
	if shareCreate.Code != http.StatusCreated && shareCreate.Code != http.StatusOK {
		t.Fatalf("expected share link create success, got %d: %s", shareCreate.Code, shareCreate.Body.String())
	}
	var shareOut struct {
		ShareLink struct {
			Token string `json:"token"`
		} `json:"shareLink"`
		Token string `json:"token"`
	}
	_ = json.Unmarshal(shareCreate.Body.Bytes(), &shareOut)
	tok := shareOut.ShareLink.Token
	if tok == "" {
		tok = shareOut.Token
	}

	resolved := doReq(http.MethodGet, "/api/shares/resolve/"+tok, "", "")
	if resolved.Code != http.StatusOK {
		t.Fatalf("expected 200 resolve share, got %d: %s", resolved.Code, resolved.Body.String())
	}
	var resPayload struct {
		Flipbook domain.Flipbook `json:"flipbook"`
	}
	_ = json.Unmarshal(resolved.Body.Bytes(), &resPayload)
	if resPayload.Flipbook.UserID != "" {
		t.Fatalf("expected zero owner PII on public share, got userId=%q", resPayload.Flipbook.UserID)
	}
	ctrls, _ := resPayload.Flipbook.StyleConfig["controls"].(map[string]any)
	if dl, _ := ctrls["showDownload"].(bool); dl {
		t.Fatalf("expected showDownload=false when shareLink.allowDownload=false")
	}
	if pr, _ := ctrls["showPrint"].(bool); !pr {
		t.Fatalf("expected showPrint=true when both editorConfig and shareLink allow print")
	}

	// 6. PatchStyle cross-tenant media asset IDOR & viewer mutation block
	fbOther, _ := fbRepo.Create(context.Background(), domain.Flipbook{
		ID:            "33333333-3333-4333-8333-333333333333",
		UserID:        "user_viewer",
		Title:         "Viewer Old Book",
		Visibility:    "public",
		PublishStatus: "published",
	})
	if rec := doReq(http.MethodPatch, "/api/flipbooks/"+fbOther.ID+"/style", viewerTok, `{"logo":{"assetId":"`+compOut.Asset.ID+`"}}`); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for viewer mutating style, got %d: %s", rec.Code, rec.Body.String())
	}
	editorTok := signListTestJWT(priv, "user_editor_2", "", "")
	_ = userRepo.UpsertFromWebhook(context.Background(), "user_editor_2", "ed2@example.com", "Editor 2", now)
	fbEd, _ := fbRepo.Create(context.Background(), domain.Flipbook{
		ID:            "44444444-4444-4444-8444-444444444444",
		UserID:        "user_editor_2",
		Title:         "Editor Book",
		Visibility:    "public",
		PublishStatus: "published",
	})
	if rec := doReq(http.MethodPatch, "/api/flipbooks/"+fbEd.ID+"/style", editorTok, `{"logo":{"assetId":"`+compOut.Asset.ID+`"}}`); rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-tenant assetId in PatchStyle, got %d: %s", rec.Code, rec.Body.String())
	}

	// 7. Password-protected public flipbook hides pages via Detail without valid passcode header
	if rec := doReq(http.MethodPatch, "/api/flipbooks/"+fb.ID+"/password", ownerTok, `{"password":"secret99","enabled":true}`); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 PatchPassword, got %d: %s", rec.Code, rec.Body.String())
	}
	detLocked := doReq(http.MethodGet, "/api/flipbooks/"+fb.ID, "", "")
	if detLocked.Code != http.StatusOK {
		t.Fatalf("expected 200 sanitized Detail when locked, got %d", detLocked.Code)
	}
	var lockedBook domain.Flipbook
	_ = json.Unmarshal(detLocked.Body.Bytes(), &lockedBook)
	if !lockedBook.PasswordProtected || len(lockedBook.Pages) != 0 {
		t.Fatalf("expected protected Detail pages stripped when locked, got passwordProtected=%v pages=%d", lockedBook.PasswordProtected, len(lockedBook.Pages))
	}
	detUnlockReq := httptest.NewRequest(http.MethodGet, "/api/flipbooks/"+fb.ID, nil)
	detUnlockReq.Header.Set("X-Flipbook-Passcode", "secret99")
	detUnlocked := httptest.NewRecorder()
	router.ServeHTTP(detUnlocked, detUnlockReq)
	var unlockedBook domain.Flipbook
	_ = json.Unmarshal(detUnlocked.Body.Bytes(), &unlockedBook)
	if len(unlockedBook.Pages) != 3 {
		t.Fatalf("expected 3 pages with valid X-Flipbook-Passcode, got %d", len(unlockedBook.Pages))
	}
}
