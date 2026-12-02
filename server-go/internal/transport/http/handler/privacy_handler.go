package handler

import (
	"net/http"

	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/service"
	"flipbook/server-go/internal/transport/http/httpx"
	"github.com/go-chi/chi/v5"
)

// PrivacyHandler handles async self-service privacy data export requests.
type PrivacyHandler struct {
	privacySvc *service.PrivacyService
}

// NewPrivacyHandler constructs a PrivacyHandler.
func NewPrivacyHandler(privacySvc *service.PrivacyService) *PrivacyHandler {
	return &PrivacyHandler{privacySvc: privacySvc}
}

func (h *PrivacyHandler) RequestExport(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	job, err := h.privacySvc.RequestExport(r.Context(), id)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusAccepted, map[string]any{"export": job})
	return nil
}

func (h *PrivacyHandler) ListExports(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	items, err := h.privacySvc.ListExports(r.Context(), id.ClerkUserID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"exports": items})
	return nil
}

func (h *PrivacyHandler) GetExport(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	job, err := h.privacySvc.GetExport(r.Context(), chi.URLParam(r, "exportId"), id.ClerkUserID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"export": job})
	return nil
}

func (h *PrivacyHandler) DownloadExport(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	data, filename, err := h.privacySvc.DownloadPayload(r.Context(), chi.URLParam(r, "exportId"), id.ClerkUserID)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
	return nil
}
