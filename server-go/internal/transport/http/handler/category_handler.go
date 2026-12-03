package handler

import (
	"context"
	"net/http"
	"strings"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/util"
	"github.com/go-chi/chi/v5"
)

// CategoryHandler serves /api/categories CRUD endpoints with strict workspace RBAC.
type CategoryHandler struct {
	txm  *postgres.TxManager
	repo *repository.CategoryRepo
}

// NewCategoryHandler constructs a CategoryHandler.
func NewCategoryHandler(txm *postgres.TxManager, repo *repository.CategoryRepo) *CategoryHandler {
	return &CategoryHandler{txm: txm, repo: repo}
}

func (h *CategoryHandler) authorizeScope(ctx context.Context, userID, orgID string, requireEdit bool) error {
	conn := h.txm.Conn(ctx)
	if conn == nil {
		return nil
	}
	var roleStr string
	var isSuspended bool
	if err := conn.QueryRow(ctx,
		`SELECT COALESCE(role, 'viewer'), COALESCE(is_suspended, false) FROM public.profiles WHERE id = $1 LIMIT 1`,
		userID,
	).Scan(&roleStr, &isSuspended); err == nil {
		if isSuspended {
			return apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
		}
		if orgID == "" && requireEdit && domain.Role(roleStr) == domain.RoleViewer {
			return apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access.")
		}
	}

	if orgID != "" {
		if !util.IsUUID(orgID) {
			return apperr.BadRequest("Invalid organization ID.")
		}
		var memberRole, memberStatus string
		if err := conn.QueryRow(ctx,
			`SELECT role, status FROM public.workspace_members WHERE workspace_id = $1::uuid AND user_id = $2 LIMIT 1`,
			orgID, userID,
		).Scan(&memberRole, &memberStatus); err != nil {
			return apperr.Forbidden(apperr.CodeForbiddenWorkspace, "You are not a member of this organization.")
		}
		if memberStatus != string(domain.MemberActive) {
			return apperr.Forbidden(apperr.CodeMemberSuspended, "Your organization membership is suspended.")
		}
		if requireEdit && domain.Role(memberRole) == domain.RoleViewer {
			return apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access in this organization.")
		}
	}
	return nil
}

func (h *CategoryHandler) List(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.authorizeScope(r.Context(), id.ClerkUserID, orgID, false); err != nil {
		return err
	}
	items, err := h.repo.List(r.Context(), id.ClerkUserID, orgID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"categories": items})
	return nil
}

func (h *CategoryHandler) Create(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.authorizeScope(r.Context(), id.ClerkUserID, orgID, true); err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}](w, r, 32<<10, true)
	if err != nil {
		return err
	}
	created, err := h.repo.Create(r.Context(), id.ClerkUserID, orgID, body.Name, body.Color)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, created)
	return nil
}

func (h *CategoryHandler) Update(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.authorizeScope(r.Context(), id.ClerkUserID, orgID, true); err != nil {
		return err
	}
	catID := chi.URLParam(r, "id")
	body, err := httpx.DecodeJSON[struct {
		Name  *string `json:"name"`
		Color *string `json:"color"`
	}](w, r, 32<<10, true)
	if err != nil {
		return err
	}
	updated, err := h.repo.Update(r.Context(), id.ClerkUserID, orgID, catID, body.Name, body.Color)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}

func (h *CategoryHandler) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.authorizeScope(r.Context(), id.ClerkUserID, orgID, true); err != nil {
		return err
	}
	catID := chi.URLParam(r, "id")
	if err := h.repo.Delete(r.Context(), id.ClerkUserID, orgID, catID); err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
	return nil
}
