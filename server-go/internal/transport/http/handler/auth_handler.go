package handler

import (
	"net/http"
	"strings"

	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/service"
	"flipbook/server-go/internal/transport/http/httpx"
	"github.com/go-chi/chi/v5"
)

// AuthHandler exposes /api/auth/me/access, /api/auth/account, and OAuth connection status.
type AuthHandler struct {
	authSvc *service.AuthService
}

// NewAuthHandler constructs an AuthHandler.
func NewAuthHandler(authSvc *service.AuthService) *AuthHandler {
	return &AuthHandler{authSvc: authSvc}
}

func (h *AuthHandler) GetMeAccess(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if orgID == "" {
		orgID = strings.TrimSpace(r.URL.Query().Get("orgId"))
	}
	snap, err := h.authSvc.GetAccessSnapshot(r.Context(), id, orgID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, snap)
	return nil
}

// GetOAuthConnection verifies a user's Clerk OAuth provider connection without exposing the raw token.
func (h *AuthHandler) GetOAuthConnection(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	provider := chi.URLParam(r, "provider")
	info, err := h.authSvc.GetProviderOAuthToken(r.Context(), id.ClerkUserID, provider)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"connected": true,
		"provider":  info.Provider,
		"scopes":    info.Scopes,
	})
	return nil
}

func (h *AuthHandler) DeleteAccount(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.authSvc.DeleteAccount(r.Context(), id.ClerkUserID); err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"deleted": true, "userId": id.ClerkUserID})
	return nil
}
