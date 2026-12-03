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

func signUploadTestJWT(priv *rsa.PrivateKey, sub string) string {
	hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT", "kid": "k1"})
	pld, _ := json.Marshal(map[string]any{
		"sub":   sub,
		"iss":   "https://example.clerk.accounts.dev",
		"exp":   time.Now().Add(5 * time.Minute).Unix(),
		"email": sub + "@example.com",
	})
	in := base64.RawURLEncoding.EncodeToString(hdr) + "." + base64.RawURLEncoding.EncodeToString(pld)
	sum := sha256.Sum256([]byte(in))
	sig, _ := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	return in + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func TestUploadPresignCompleteCategoriesAndOrganize(t *testing.T) {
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
	mediaRepo := repository.NewMediaRepo(txm)
	fbRepo := repository.NewFlipbookRepo(txm)
	catRepo := repository.NewCategoryRepo(txm)
	colRepo := repository.NewCollectionRepo(txm, fbRepo)

	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient)
	wsSvc := service.NewWorkspaceService(txm, wsRepo, auditRepo)
	storageSvc := service.NewStorageService(r2Client, mediaRepo)
	webhookSvc := service.NewWebhookService(txm, webhookRepo, userRepo)

	fbHandler := handler.NewFlipbookHandler(cfg, r2Client, fbRepo, txm)
	fbHandler.SetCategoryRepo(catRepo)

	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:      handler.NewHealthHandler(cfg, nil, r2Client),
		Auth:        handler.NewAuthHandler(authSvc),
		Webhook:     handler.NewClerkWebhookHandler(cfg, webhookSvc),
		WS:          handler.NewWorkspaceHandler(cfg, wsSvc),
		Media:       handler.NewMediaHandler(cfg, storageSvc, wsSvc),
		Flipbook:    fbHandler,
		Platform:    handler.NewPlatformHandler(cfg, txm, fbRepo),
		Collections: handler.NewCollectionHandler(txm, colRepo),
		Categories:  handler.NewCategoryHandler(txm, catRepo),
	})

	tokA := signUploadTestJWT(priv, "user_alpha")
	tokB := signUploadTestJWT(priv, "user_beta")

	doReq := func(method, path, tok string, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		if tok != "" {
			req.Header.Set("Authorization", "Bearer "+tok)
		}
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Presign rejects non-PDF & >100MB
	if rec := doReq(http.MethodPost, "/api/ebooks/uploads/presign", tokA, `{"filename":"notes.txt","contentType":"text/plain","sizeBytes":1024}`); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for non-pdf, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doReq(http.MethodPost, "/api/ebooks/uploads/presign", tokA, `{"filename":"huge.pdf","contentType":"application/pdf","sizeBytes":209715200}`); rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 for >100MB, got %d: %s", rec.Code, rec.Body.String())
	}

	// 2. Presign valid PDF
	presignRec := doReq(http.MethodPost, "/api/ebooks/uploads/presign", tokA, `{"filename":"Physics_Guide-1.pdf","contentType":"application/pdf","sizeBytes":4096}`)
	if presignRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on presign, got %d: %s", presignRec.Code, presignRec.Body.String())
	}
	var presignResp struct {
		EbookID   string `json:"ebookId"`
		ObjectKey string `json:"objectKey"`
	}
	_ = json.Unmarshal(presignRec.Body.Bytes(), &presignResp)
	if presignResp.EbookID == "" || presignResp.ObjectKey == "" {
		t.Fatalf("expected ebookId and objectKey, got %+v", presignResp)
	}

	// 3. Complete upload returns 202 Accepted
	completeBody, _ := json.Marshal(map[string]any{
		"ebookId":   presignResp.EbookID,
		"objectKey": presignResp.ObjectKey,
		"filename":  "Physics_Guide-1.pdf",
		"sizeBytes": 4096,
	})
	completeRec := doReq(http.MethodPost, "/api/ebooks/uploads/complete", tokA, string(completeBody))
	if completeRec.Code != http.StatusAccepted {
		t.Fatalf("expected 202 on complete, got %d: %s", completeRec.Code, completeRec.Body.String())
	}
	var completeResp struct {
		Ebook struct {
			ID               string `json:"id"`
			Title            string `json:"title"`
			ProcessingStatus string `json:"processingStatus"`
		} `json:"ebook"`
		JobID string `json:"jobId"`
	}
	_ = json.Unmarshal(completeRec.Body.Bytes(), &completeResp)
	if completeResp.Ebook.ProcessingStatus != "processing" || completeResp.JobID == "" {
		t.Fatalf("unexpected complete response: %+v", completeResp)
	}

	// 4. Category CRUD (create, duplicate 409, invalid color 422)
	catRec := doReq(http.MethodPost, "/api/categories", tokA, `{"name":"Courseware","color":"coral"}`)
	if catRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 on category create, got %d: %s", catRec.Code, catRec.Body.String())
	}
	var cat struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(catRec.Body.Bytes(), &cat)

	dupRec := doReq(http.MethodPost, "/api/categories", tokA, `{"name":"courseware","color":"blue"}`)
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on duplicate category, got %d: %s", dupRec.Code, dupRec.Body.String())
	}
	badColorRec := doReq(http.MethodPost, "/api/categories", tokA, `{"name":"Guides","color":"purple"}`)
	if badColorRec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 on invalid purple color, got %d: %s", badColorRec.Code, badColorRec.Body.String())
	}

	// 5. Organize ebook (title + categories + status) & IDOR check
	orgBody, _ := json.Marshal(map[string]any{
		"title":       "Physics Guide Updated",
		"categoryIds": []string{cat.ID},
		"status":      "published",
	})
	idorRec := doReq(http.MethodPatch, "/api/ebooks/"+completeResp.Ebook.ID+"/organize", tokB, string(orgBody))
	if idorRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on cross-user organize, got %d: %s", idorRec.Code, idorRec.Body.String())
	}

	orgRec := doReq(http.MethodPatch, "/api/ebooks/"+completeResp.Ebook.ID+"/organize", tokA, string(orgBody))
	if orgRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on organize, got %d: %s", orgRec.Code, orgRec.Body.String())
	}

	// 6. Safe delete category preserves ebook
	delCatRec := doReq(http.MethodDelete, "/api/categories/"+cat.ID, tokA, "")
	if delCatRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on category delete, got %d: %s", delCatRec.Code, delCatRec.Body.String())
	}
	listRec := doReq(http.MethodGet, "/api/ebooks?mine=true", tokA, "")
	if listRec.Code != http.StatusOK || !bytes.Contains(listRec.Body.Bytes(), []byte("Physics Guide Updated")) {
		t.Fatalf("expected ebook preserved after category delete, got %d: %s", listRec.Code, listRec.Body.String())
	}

	// 7. Route-table verification: confirm every Upload Ebook modal & category route is registered (never 404)
	routeChecks := []struct {
		method string
		path   string
	}{
		{http.MethodPost, "/api/ebooks/uploads/presign"},
		{http.MethodPost, "/api/ebooks/uploads/complete"},
		{http.MethodPatch, "/api/ebooks/" + completeResp.Ebook.ID + "/organize"},
		{http.MethodGet, "/api/categories"},
		{http.MethodPost, "/api/categories"},
		{http.MethodPatch, "/api/categories/" + cat.ID},
		{http.MethodDelete, "/api/categories/" + cat.ID},
	}
	for _, rc := range routeChecks {
		rec := doReq(rc.method, rc.path, "", "{}")
		if rec.Code == http.StatusNotFound || rec.Code == http.StatusMethodNotAllowed {
			t.Fatalf("route %s %s is not registered (got %d: %s)", rc.method, rc.path, rec.Code, rec.Body.String())
		}
	}
}
