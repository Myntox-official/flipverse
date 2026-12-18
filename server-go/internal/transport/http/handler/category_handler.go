package handler

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/service"
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/util"
	"github.com/go-chi/chi/v5"
	"golang.org/x/sync/singleflight"
)

// CategoryHandler serves /api/categories CRUD endpoints with strict workspace RBAC.
type CategoryHandler struct {
	txm       *postgres.TxManager
	repo      *repository.CategoryRepo
	auth      *service.AuthService
	mu        sync.RWMutex
	listCache map[string]cachedCategoryList
	listSF    singleflight.Group
}

type cachedCategoryList struct {
	items     []domain.Category
	expiresAt time.Time
}

// NewCategoryHandler constructs a CategoryHandler.
func NewCategoryHandler(txm *postgres.TxManager, repo *repository.CategoryRepo) *CategoryHandler {
	return &CategoryHandler{
		txm:       txm,
		repo:      repo,
		listCache: make(map[string]cachedCategoryList),
	}
}

// SetAuthService attaches the shared AuthService for cached scope authorization.
func (h *CategoryHandler) SetAuthService(auth *service.AuthService) {
	h.auth = auth
}

func (h *CategoryHandler) invalidateScopeCache(userID, orgID string) {
	h.mu.Lock()
	delete(h.listCache, userID+"\x00"+orgID)
	h.mu.Unlock()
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

func (h *CategoryHandler) checkScope(ctx context.Context, id domain.AuthIdentity, orgID string, requireEdit bool) error {
	if h.auth != nil {
		return h.auth.AuthorizeScope(ctx, id, orgID, requireEdit)
	}
	return h.authorizeScope(ctx, id.ClerkUserID, orgID, requireEdit)
}

func (h *CategoryHandler) List(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, false); err != nil {
		return err
	}
	cacheKey := id.ClerkUserID + "\x00" + orgID
	h.mu.RLock()
	cached, ok := h.listCache[cacheKey]
	h.mu.RUnlock()
	if ok && time.Now().Before(cached.expiresAt) {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"categories": cached.items})
		return nil
	}
	val, sfErr, _ := h.listSF.Do(cacheKey, func() (any, error) {
		items, listErr := h.repo.List(r.Context(), id.ClerkUserID, orgID)
		if listErr != nil {
			return nil, listErr
		}
		h.mu.Lock()
		h.listCache[cacheKey] = cachedCategoryList{items: items, expiresAt: time.Now().Add(30 * time.Second)}
		h.mu.Unlock()
		return items, nil
	})
	if sfErr != nil {
		return sfErr
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"categories": val.([]domain.Category)})
	return nil
}

func (h *CategoryHandler) Create(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, true); err != nil {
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
	h.invalidateScopeCache(id.ClerkUserID, orgID)
	httpx.WriteJSON(w, http.StatusCreated, created)
	return nil
}

func (h *CategoryHandler) Update(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, true); err != nil {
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
	h.invalidateScopeCache(id.ClerkUserID, orgID)
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}

func (h *CategoryHandler) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, true); err != nil {
		return err
	}
	catID := chi.URLParam(r, "id")
	if err := h.repo.Delete(r.Context(), id.ClerkUserID, orgID, catID); err != nil {
		return err
	}
	h.invalidateScopeCache(id.ClerkUserID, orgID)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"deleted": true})
	return nil
}
