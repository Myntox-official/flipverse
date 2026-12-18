package handler

import (
	"context"
	"io"
	"net/http"
	"strings"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/media"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/service"
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/util"
	"github.com/go-chi/chi/v5"
)

// MediaVaultHandler serves /api/media/* endpoints for workspace-scoped Editor media in Cloudflare R2.
type MediaVaultHandler struct {
	cfg     config.Config
	txm     *postgres.TxManager
	r2      *r2.Client
	repo    *repository.MediaVaultRepo
	authSvc *service.AuthService
}

func NewMediaVaultHandler(
	cfg config.Config,
	txm *postgres.TxManager,
	r2Client *r2.Client,
	repo *repository.MediaVaultRepo,
	authSvc *service.AuthService,
) *MediaVaultHandler {
	return &MediaVaultHandler{
		cfg:     cfg,
		txm:     txm,
		r2:      r2Client,
		repo:    repo,
		authSvc: authSvc,
	}
}

type presignMediaVaultReq struct {
	AssetKind string `json:"assetKind"`
	Filename  string `json:"filename"`
	MimeType  string `json:"mimeType"`
	SizeBytes int64  `json:"sizeBytes"`
}

type completeMediaVaultReq struct {
	AssetKind  string `json:"assetKind"`
	R2Key      string `json:"r2Key"`
	Filename   string `json:"filename"`
	MimeType   string `json:"mimeType"`
	SizeBytes  int64  `json:"sizeBytes"`
	DurationMs *int   `json:"durationMs,omitempty"`
	Width      *int   `json:"width,omitempty"`
	Height     *int   `json:"height,omitempty"`
}

func resolveEffectiveMediaOrgID(r *http.Request, id domain.AuthIdentity) string {
	if hdr := strings.TrimSpace(r.Header.Get("x-org-id")); hdr != "" {
		return hdr
	}
	if util.IsUUID(id.OrgID) {
		return id.OrgID
	}
	return ""
}

func (h *MediaVaultHandler) authorizeScope(ctx context.Context, id domain.AuthIdentity, orgID string, requireEdit bool) (string, error) {
	if h.authSvc != nil {
		snap, err := h.authSvc.GetAccessSnapshot(ctx, id, orgID)
		if err != nil {
			return "", err
		}
		if susp, _ := snap.User["isSuspended"].(bool); susp {
			return "", apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
		}
		roleStr, _ := snap.User["role"].(string)
		if requireEdit && (domain.Role(roleStr) == domain.RoleViewer || strings.EqualFold(id.OrgRole, "org:viewer") || strings.EqualFold(id.OrgRole, "viewer")) {
			return "", apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access.")
		}
	}

	if orgID != "" {
		if !util.IsUUID(orgID) {
			return "", apperr.BadRequest("Invalid organization ID.")
		}
		conn := h.txm.Conn(ctx)
		if conn != nil {
			var memberRole, memberStatus string
			if err := conn.QueryRow(ctx,
				`SELECT role, status FROM public.workspace_members WHERE workspace_id = $1::uuid AND user_id = $2 LIMIT 1`,
				orgID, id.ClerkUserID,
			).Scan(&memberRole, &memberStatus); err != nil {
				return "", apperr.Forbidden(apperr.CodeForbiddenWorkspace, "You are not a member of this organization.")
			}
			if memberStatus != "active" {
				return "", apperr.Forbidden(apperr.CodeForbidden, "Workspace membership is not active.")
			}
			if requireEdit && domain.Role(memberRole) == domain.RoleViewer {
				return "", apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access.")
			}
		}
		return orgID, nil
	}
	return id.ClerkUserID, nil
}

func (h *MediaVaultHandler) ResolveURL(ctx context.Context, r2Key string, allowPublic bool) string {
	if strings.TrimSpace(r2Key) == "" || h.r2 == nil || !h.r2.IsConfigured() {
		return ""
	}
	if allowPublic {
		if pub := h.r2.PublicURL(r2Key); pub != "" {
			return pub
		}
	}
	ttl := 5 * time.Minute
	if allowPublic {
		ttl = 15 * time.Minute
	}
	u, err := h.r2.PresignGetObject(ctx, r2Key, ttl)
	if err != nil {
		return ""
	}
	return u
}

func (h *MediaVaultHandler) ResolveAssetID(ctx context.Context, assetID string, allowPublic bool) string {
	if strings.TrimSpace(assetID) == "" || h.repo == nil {
		return ""
	}
	asset, err := h.repo.GetByID(ctx, assetID)
	if err != nil {
		return ""
	}
	return h.ResolveURL(ctx, asset.R2Key, allowPublic)
}

func (h *MediaVaultHandler) Presign(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := resolveEffectiveMediaOrgID(r, id)
	scopeID, err := h.authorizeScope(r.Context(), id, orgID, true)
	if err != nil {
		return err
	}

	req, err := httpx.DecodeJSON[presignMediaVaultReq](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	ext, normalizedMime, spec, err := media.ValidateSpec(req.AssetKind, req.MimeType, req.SizeBytes)
	if err != nil {
		return err
	}
	key, err := media.BuildVaultKey(scopeID, req.AssetKind, ext)
	if err != nil {
		return err
	}

	const ttl = 10 * time.Minute
	var uploadURL string
	if h.r2 != nil && h.r2.IsConfigured() {
		uploadURL, err = h.r2.PresignPutObject(r.Context(), key, normalizedMime, req.SizeBytes, ttl)
		if err != nil {
			return apperr.Internal("Failed to sign Cloudflare R2 upload URL.", err)
		}
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"uploadUrl": uploadURL,
		"r2Key":     key,
		"mimeType":  normalizedMime,
		"maxBytes":  spec.MaxBytes,
		"expiresIn": int(ttl.Seconds()),
	})
	return nil
}

func (h *MediaVaultHandler) Complete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := resolveEffectiveMediaOrgID(r, id)
	scopeID, err := h.authorizeScope(r.Context(), id, orgID, true)
	if err != nil {
		return err
	}

	req, err := httpx.DecodeJSON[completeMediaVaultReq](w, r, h.cfg.MaxBodyBytes, true)
	if err != nil {
		return err
	}
	_, normalizedMime, spec, err := media.ValidateSpec(req.AssetKind, req.MimeType, req.SizeBytes)
	if err != nil {
		return err
	}

	expectedPrefix := "workspaces/" + scopeID + "/media/" + spec.Folder + "/"
	if !strings.HasPrefix(req.R2Key, expectedPrefix) || strings.Contains(req.R2Key, "..") {
		return apperr.Forbidden(apperr.CodeForbidden, "Media key does not belong to the active workspace.")
	}

	verifiedSize := req.SizeBytes
	verifiedMime := normalizedMime
	if h.r2 != nil && h.r2.IsConfigured() {
		sz, _, headErr := h.r2.HeadObject(r.Context(), req.R2Key)
		if headErr != nil {
			return apperr.BadRequest("Uploaded media object was not found in Cloudflare R2.")
		}
		if sz <= 0 || sz > spec.MaxBytes {
			_ = h.r2.DeleteObject(r.Context(), req.R2Key)
			return apperr.New(413, apperr.CodePayloadTooLarge, "Uploaded media exceeds size limit.")
		}
		verifiedSize = sz

		body, _, _, _, rangeErr := h.r2.GetObjectRange(r.Context(), req.R2Key, "bytes=0-511")
		if rangeErr != nil {
			_ = h.r2.DeleteObject(r.Context(), req.R2Key)
			return apperr.BadRequest("Unable to inspect uploaded media header.")
		}
		headerBytes, readErr := io.ReadAll(io.LimitReader(body, 512))
		_ = body.Close()
		if readErr != nil {
			_ = h.r2.DeleteObject(r.Context(), req.R2Key)
			return apperr.BadRequest("Unable to read uploaded media header.")
		}
		detected, ok := media.VerifyMagicBytes(strings.ToLower(strings.TrimSpace(req.AssetKind)), headerBytes)
		if !ok {
			_ = h.r2.DeleteObject(r.Context(), req.R2Key)
			return apperr.BadRequest("File contents failed magic-byte security verification.")
		}
		verifiedMime = detected
	}

	var orgPtr *string
	if orgID != "" && util.IsUUID(orgID) {
		org := orgID
		orgPtr = &org
	}

	asset, err := h.repo.Create(r.Context(), repository.MediaAsset{
		UserID:           id.ClerkUserID,
		OrganizationID:   orgPtr,
		AssetKind:        strings.ToLower(strings.TrimSpace(req.AssetKind)),
		R2Key:            req.R2Key,
		OriginalFilename: media.SanitizeFilename(req.Filename),
		MimeType:         verifiedMime,
		SizeBytes:        verifiedSize,
		DurationMs:       req.DurationMs,
		Width:            req.Width,
		Height:           req.Height,
	})
	if err != nil {
		return err
	}

	asset.URL = h.ResolveURL(r.Context(), asset.R2Key, false)
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{
		"asset": asset,
		"url":   asset.URL,
	})
	return nil
}

func (h *MediaVaultHandler) List(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := resolveEffectiveMediaOrgID(r, id)
	if _, err := h.authorizeScope(r.Context(), id, orgID, false); err != nil {
		return err
	}

	kind := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("kind")))
	if kind != "" {
		if _, ok := media.Specs[kind]; !ok {
			return apperr.BadRequest("Invalid media asset kind filter.")
		}
	}

	assets, err := h.repo.ListByScope(r.Context(), id.ClerkUserID, orgID, kind)
	if err != nil {
		return err
	}
	for i := range assets {
		assets[i].URL = h.ResolveURL(r.Context(), assets[i].R2Key, false)
	}

	w.Header().Set("Cache-Control", "private, no-store")
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"assets": assets,
	})
	return nil
}

func (h *MediaVaultHandler) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := resolveEffectiveMediaOrgID(r, id)
	if _, err := h.authorizeScope(r.Context(), id, orgID, true); err != nil {
		return err
	}

	assetID := strings.TrimSpace(chi.URLParam(r, "id"))
	if !util.IsUUID(assetID) {
		return apperr.BadRequest("Invalid media asset ID.")
	}

	deleted, err := h.repo.DeleteScoped(r.Context(), assetID, id.ClerkUserID, orgID)
	if err != nil {
		return err
	}
	if h.r2 != nil && h.r2.IsConfigured() && deleted.R2Key != "" {
		_ = h.r2.DeleteObject(r.Context(), deleted.R2Key)
	}

	httpx.WriteNoContent(w)
	return nil
}
