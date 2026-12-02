package handler

import (
	"net/http"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/service"
	"flipbook/server-go/internal/transport/http/dto"
	"flipbook/server-go/internal/transport/http/httpx"
	"github.com/go-chi/chi/v5"
)

// MediaHandler serves /api/v1/media/* direct-to-R2 presigned upload, confirmation, download, and deletion.
type MediaHandler struct {
	cfg        config.Config
	storageSvc *service.StorageService
	wsSvc      *service.WorkspaceService
}

// NewMediaHandler constructs a MediaHandler.
func NewMediaHandler(cfg config.Config, storageSvc *service.StorageService, wsSvc *service.WorkspaceService) *MediaHandler {
	return &MediaHandler{cfg: cfg, storageSvc: storageSvc, wsSvc: wsSvc}
}

func (h *MediaHandler) PresignUpload(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	req, err := httpx.DecodeAndValidate[dto.PresignMediaUploadRequest](w, r, h.cfg.MaxBodyBytes)
	if err != nil {
		return err
	}
	if _, _, err := h.wsSvc.Authorize(r.Context(), req.WorkspaceID, id.ClerkUserID, domain.PermResourceWrite, false); err != nil {
		return err
	}
	res, err := h.storageSvc.InitPresignedUpload(r.Context(), req.WorkspaceID, id.ClerkUserID, req.Category, req.ContentType, req.SizeBytes)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, res)
	return nil
}

func (h *MediaHandler) ConfirmUpload(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	wsID := r.URL.Query().Get("workspaceId")
	if _, _, err := h.wsSvc.Authorize(r.Context(), wsID, id.ClerkUserID, domain.PermResourceWrite, false); err != nil {
		return err
	}
	obj, err := h.storageSvc.ConfirmUpload(r.Context(), wsID, chi.URLParam(r, "mediaId"))
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"media": obj})
	return nil
}

func (h *MediaHandler) PresignDownload(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	wsID := r.URL.Query().Get("workspaceId")
	if _, _, err := h.wsSvc.Authorize(r.Context(), wsID, id.ClerkUserID, domain.PermResourceRead, false); err != nil {
		return err
	}
	url, err := h.storageSvc.PresignDownload(r.Context(), wsID, chi.URLParam(r, "mediaId"))
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"downloadUrl": url})
	return nil
}

func (h *MediaHandler) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	wsID := r.URL.Query().Get("workspaceId")
	if _, _, err := h.wsSvc.Authorize(r.Context(), wsID, id.ClerkUserID, domain.PermResourceWrite, false); err != nil {
		return err
	}
	if err := h.storageSvc.DeleteMedia(r.Context(), wsID, chi.URLParam(r, "mediaId")); err != nil {
		return err
	}
	httpx.WriteNoContent(w)
	return nil
}
