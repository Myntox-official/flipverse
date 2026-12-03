package handler

import (
	"context"
	"testing"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
)

func TestPrivacyAndSSRFHardening(t *testing.T) {
	// 1. SSRF URL guardrails block metadata and private/loopback IPs while allowing relative & public HTTPS
	for _, blocked := range []string{
		"http://169.254.169.254/latest/meta-data/",
		"http://metadata.google.internal/computeMetadata/v1/",
		"http://127.0.0.1:8080/internal",
		"http://10.0.0.1/admin",
		"http://192.168.1.1/router",
		"javascript:alert(1)",
	} {
		if err := validateHTTPOrRelativeURL(blocked); err == nil {
			t.Fatalf("expected SSRF/scheme block for %q", blocked)
		}
	}

	for _, allowed := range []string{
		"https://cdn.example.com/book.pdf",
		"/api/assets/r2/flipbooks/123/page.jpg",
	} {
		if err := validateHTTPOrRelativeURL(allowed); err != nil {
			t.Fatalf("expected %q allowed, got %v", allowed, err)
		}
	}

	// 2. Public flipbook sanitization strips owner PII & internal tenant IDs
	orgID := "org_secret"
	r2Prefix := "flipbooks/book_1/"
	sanitized := sanitizePublicFlipbook(domain.Flipbook{
		ID:          "book_1",
		Title:       "Public Guide",
		UserID:      "user_owner_123",
		CreatedBy:   "user_owner_123",
		WorkspaceID: "ws_secret",
		OrgID:       &orgID,
		R2Prefix:    &r2Prefix,
	})
	if sanitized.UserID != "" || sanitized.CreatedBy != "" || sanitized.WorkspaceID != "" || sanitized.OrgID != nil || sanitized.R2Prefix != nil {
		t.Fatalf("expected owner/tenant metadata stripped, got %+v", sanitized)
	}
	if sanitized.ID != "book_1" || sanitized.Title != "Public Guide" {
		t.Fatalf("expected public fields preserved, got %+v", sanitized)
	}

	// 3. Asset URL normalization preserves data:/https: and strips duplicate bucket/prefix cleanly
	h := &FlipbookHandler{cfg: config.Config{R2BucketName: "flipverse"}}
	if got := h.resolveAssetURL(context.Background(), "data:image/jpeg;base64,/9j/"); got != "data:image/jpeg;base64,/9j/" {
		t.Fatalf("expected data URL preserved, got %q", got)
	}
	if got := h.resolveAssetURL(context.Background(), "https://pub-123.r2.dev/a.png"); got != "https://pub-123.r2.dev/a.png" {
		t.Fatalf("expected https URL preserved, got %q", got)
	}
}
