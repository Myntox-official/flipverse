package r2

import (
	"fmt"
	"path"
	"regexp"
	"strings"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/util"
)

var safeSegmentRe = regexp.MustCompile(`[^a-zA-Z0-9_-]`)

// BuildTenantObjectKey builds a deterministic, tenant-scoped R2 key (`tenants/{workspace_id}/{category}/{uuid}{ext}`),
// never trusting raw user filenames or paths.
func BuildTenantObjectKey(workspaceID, category, ext string) (string, error) {
	cleanWS := safeSegmentRe.ReplaceAllString(strings.TrimSpace(workspaceID), "_")
	cleanCat := safeSegmentRe.ReplaceAllString(strings.TrimSpace(category), "_")
	if cleanWS == "" || cleanCat == "" {
		return "", apperr.BadRequest("workspaceId and category are required for object key")
	}
	if ext != "" && !strings.HasPrefix(ext, ".") {
		ext = "." + ext
	}
	return fmt.Sprintf("tenants/%s/%s/%s%s", cleanWS, cleanCat, util.NewUUIDv4(), strings.ToLower(ext)), nil
}

// SanitizeKey rejects path-traversal attempts and normalizes object keys.
func SanitizeKey(raw string) (string, error) {
	if raw == "" || strings.Contains(raw, "\x00") {
		return "", apperr.BadRequest("Invalid object key")
	}
	cleaned := strings.TrimLeft(path.Clean("/"+raw), "/")
	if cleaned == "" || strings.Contains(raw, "..") || strings.HasPrefix(cleaned, "..") {
		return "", apperr.BadRequest("Invalid object key")
	}
	return cleaned, nil
}
