package r2

import (
	"strings"
	"testing"
)

func TestBuildTenantObjectKeyAndSanitizeKey(t *testing.T) {
	key, err := BuildTenantObjectKey("ws_123/../../evil", "pdfs", ".PDF")
	if err != nil {
		t.Fatalf("BuildTenantObjectKey failed: %v", err)
	}
	if !strings.HasPrefix(key, "tenants/ws_123_______evil/pdfs/") || !strings.HasSuffix(key, ".pdf") {
		t.Fatalf("unexpected tenant key: %q", key)
	}

	if _, err := SanitizeKey("../secret.txt"); err == nil {
		t.Fatalf("expected traversal key to fail")
	}
	if _, err := SanitizeKey("tenants/ws/a/../b"); err == nil {
		t.Fatalf("expected embedded .. traversal to fail")
	}
	clean, err := SanitizeKey("/tenants/ws/pdfs/file.pdf")
	if err != nil || clean != "tenants/ws/pdfs/file.pdf" {
		t.Fatalf("expected clean key, got %q err=%v", clean, err)
	}
}

func TestValidateUploadSpec(t *testing.T) {
	ext, err := ValidateUploadSpec("application/pdf", 1024)
	if err != nil || ext != ".pdf" {
		t.Fatalf("expected valid pdf spec, got ext=%q err=%v", ext, err)
	}
	if _, err := ValidateUploadSpec("application/x-msdownload", 100); err == nil {
		t.Fatalf("expected executable MIME type to be rejected")
	}
	if _, err := ValidateUploadSpec("application/pdf", MaxPresignedUploadBytes+1); err == nil {
		t.Fatalf("expected oversized upload to be rejected")
	}
}
