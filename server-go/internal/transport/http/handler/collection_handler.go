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

// CollectionHandler serves /api/collections CRUD and bulk ebook move endpoints with strict RBAC.
type CollectionHandler struct {
	txm       *postgres.TxManager
	repo      *repository.CollectionRepo
	auth      *service.AuthService
	mu        sync.RWMutex
	listCache map[string]cachedCollectionList
	listSF    singleflight.Group
}

type cachedCollectionList struct {
	res       domain.CollectionListResponse
	expiresAt time.Time
}

// NewCollectionHandler constructs a CollectionHandler.
func NewCollectionHandler(txm *postgres.TxManager, repo *repository.CollectionRepo) *CollectionHandler {
	return &CollectionHandler{
		txm:       txm,
		repo:      repo,
		listCache: make(map[string]cachedCollectionList),
	}
}

// SetAuthService attaches the shared AuthService for cached scope authorization.
func (h *CollectionHandler) SetAuthService(auth *service.AuthService) {
	h.auth = auth
}

func (h *CollectionHandler) invalidateScopeCache(userID, orgID string) {
	h.mu.Lock()
	delete(h.listCache, userID+"\x00"+orgID)
	h.mu.Unlock()
}

func (h *CollectionHandler) authorizeScope(ctx context.Context, userID, orgID string, requireEdit bool) error {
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

func (h *CollectionHandler) checkScope(ctx context.Context, id domain.AuthIdentity, orgID string, requireEdit bool) error {
	if h.auth != nil {
		return h.auth.AuthorizeScope(ctx, id, orgID, requireEdit)
	}
	return h.authorizeScope(ctx, id.ClerkUserID, orgID, requireEdit)
}

func (h *CollectionHandler) List(w http.ResponseWriter, r *http.Request) error {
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
		httpx.WriteJSON(w, http.StatusOK, cached.res)
		return nil
	}
	val, sfErr, _ := h.listSF.Do(cacheKey, func() (any, error) {
		res, listErr := h.repo.List(r.Context(), id.ClerkUserID, orgID)
		if listErr != nil {
			return nil, listErr
		}
		h.mu.Lock()
		h.listCache[cacheKey] = cachedCollectionList{res: res, expiresAt: time.Now().Add(30 * time.Second)}
		h.mu.Unlock()
		return res, nil
	})
	if sfErr != nil {
		return sfErr
	}
	httpx.WriteJSON(w, http.StatusOK, val.(domain.CollectionListResponse))
	return nil
}

func (h *CollectionHandler) Create(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, true); err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		Name     string  `json:"name"`
		Color    string  `json:"color"`
		ParentID *string `json:"parentId"`
	}](w, r, 64<<10, true)
	if err != nil {
		return err
	}
	created, err := h.repo.Create(r.Context(), id.ClerkUserID, orgID, body.ParentID, body.Name, body.Color)
	if err != nil {
		return err
	}
	h.invalidateScopeCache(id.ClerkUserID, orgID)
	httpx.WriteJSON(w, http.StatusCreated, created)
	return nil
}

func (h *CollectionHandler) Update(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, true); err != nil {
		return err
	}
	colID := chi.URLParam(r, "id")
	if !util.IsUUID(colID) {
		return apperr.BadRequest("Invalid folder ID.")
	}
	raw, err := httpx.DecodeJSON[map[string]any](w, r, 64<<10, false)
	if err != nil {
		return err
	}
	var namePtr, colorPtr, parentPtr *string
	if v, ok := raw["name"].(string); ok {
		namePtr = &v
	}
	if v, ok := raw["color"].(string); ok {
		colorPtr = &v
	}
	_, hasParent := raw["parentId"]
	if v, ok := raw["parentId"].(string); ok {
		parentPtr = &v
	}
	updated, err := h.repo.Update(r.Context(), id.ClerkUserID, orgID, colID, namePtr, colorPtr, parentPtr, hasParent)
	if err != nil {
		return err
	}
	h.invalidateScopeCache(id.ClerkUserID, orgID)
	httpx.WriteJSON(w, http.StatusOK, updated)
	return nil
}

func (h *CollectionHandler) Delete(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, true); err != nil {
		return err
	}
	colID := chi.URLParam(r, "id")
	if !util.IsUUID(colID) {
		return apperr.BadRequest("Invalid folder ID.")
	}
	if err := h.repo.Delete(r.Context(), id.ClerkUserID, orgID, colID); err != nil {
		return err
	}
	h.invalidateScopeCache(id.ClerkUserID, orgID)
	httpx.WriteNoContent(w)
	return nil
}

func (h *CollectionHandler) MoveEbooks(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	orgID := strings.TrimSpace(r.Header.Get("x-org-id"))
	if err := h.checkScope(r.Context(), id, orgID, true); err != nil {
		return err
	}
	body, err := httpx.DecodeJSON[struct {
		EbookIDs     []string `json:"ebookIds"`
		CollectionID *string  `json:"collectionId"`
	}](w, r, 128<<10, true)
	if err != nil {
		return err
	}
	moved, err := h.repo.MoveFlipbooks(r.Context(), id.ClerkUserID, orgID, body.EbookIDs, body.CollectionID)
	if err != nil {
		return err
	}
	h.invalidateScopeCache(id.ClerkUserID, orgID)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"movedCount": moved})
	return nil
}
