package handler

import (
	"net/http"
	"slices"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/service"
	"flipbook/server-go/internal/transport/http/dto"
	"flipbook/server-go/internal/transport/http/httpx"
	"github.com/go-chi/chi/v5"
)

// WorkspaceHandler exposes thin HTTP endpoints delegating to WorkspaceService.
type WorkspaceHandler struct {
	cfg   config.Config
	wsSvc *service.WorkspaceService
}

// NewWorkspaceHandler constructs a WorkspaceHandler.
func NewWorkspaceHandler(cfg config.Config, wsSvc *service.WorkspaceService) *WorkspaceHandler {
	return &WorkspaceHandler{cfg: cfg, wsSvc: wsSvc}
}

func (h *WorkspaceHandler) ListWorkspaces(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	summaries, err := h.wsSvc.ListForUser(r.Context(), id)
	if err != nil {
		return err
	}
	out := make([]map[string]any, 0, len(summaries))
	for _, s := range summaries {
		out = append(out, map[string]any{
			"id":                 s.Workspace.ID,
			"name":               s.Workspace.Name,
			"slug":               s.Workspace.Slug,
			"type":               s.Workspace.Type,
			"plan":               s.Workspace.Plan,
			"ownerUserId":        s.Workspace.OwnerUserID,
			"seatLimit":          s.Workspace.SeatLimit,
			"activeSeats":        s.ActiveSeats,
			"pendingInvites":     s.PendingInvites,
			"subscriptionStatus": s.Workspace.SubscriptionStatus,
			"role":               s.Role,
		})
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"workspaces": out})
	return nil
}

func (h *WorkspaceHandler) ProvisionBilling(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	req, err := httpx.DecodeAndValidate[dto.ProvisionBillingRequest](w, r, h.cfg.MaxBodyBytes)
	if err != nil {
		return err
	}
	if !slices.Contains(h.cfg.AdminUserIDs, id.ClerkUserID) {
		return apperr.Forbidden(apperr.CodeForbidden, "Direct plan provisioning requires admin privileges or verified payment settlement.")
	}
	ws, created, err := h.wsSvc.ProvisionBilling(r.Context(), id, req.Plan, req.OrganizationName, req.SeatLimit, req.SubscriptionStatus, req.WorkspaceID)
	if err != nil {
		return err
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	httpx.WriteJSON(w, status, map[string]any{"workspace": ws})
	return nil
}

func (h *WorkspaceHandler) CreateInvitation(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	req, err := httpx.DecodeAndValidate[dto.CreateInvitationRequest](w, r, h.cfg.MaxBodyBytes)
	if err != nil {
		return err
	}
	inv, acceptURL, err := h.wsSvc.CreateInvitation(r.Context(), chi.URLParam(r, "workspaceId"), id, req.Email, req.Role)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{
		"invitation": inv,
		"acceptUrl":  acceptURL,
	})
	return nil
}

func (h *WorkspaceHandler) ListInvitations(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	ws, list, active, pending, err := h.wsSvc.ListInvitations(r.Context(), chi.URLParam(r, "workspaceId"), id.ClerkUserID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"invitations":    list,
		"seatLimit":      ws.SeatLimit,
		"activeSeats":    active,
		"pendingInvites": pending,
	})
	return nil
}

func (h *WorkspaceHandler) ResendInvitation(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	inv, acceptURL, err := h.wsSvc.ResendInvitation(r.Context(), chi.URLParam(r, "workspaceId"), chi.URLParam(r, "inviteId"), id.ClerkUserID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"invitation": inv,
		"acceptUrl":  acceptURL,
	})
	return nil
}

func (h *WorkspaceHandler) RevokeInvitation(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	inv, err := h.wsSvc.RevokeInvitation(r.Context(), chi.URLParam(r, "workspaceId"), chi.URLParam(r, "inviteId"), id.ClerkUserID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"invitation": inv})
	return nil
}

func (h *WorkspaceHandler) PreviewInvitation(w http.ResponseWriter, r *http.Request) error {
	tok := r.URL.Query().Get("token")
	if tok == "" {
		return apperr.BadRequest("token query parameter is required.")
	}
	preview, err := h.wsSvc.PreviewInvitation(r.Context(), tok)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, preview)
	return nil
}

func (h *WorkspaceHandler) AcceptInvitation(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	req, err := httpx.DecodeAndValidate[dto.AcceptInvitationRequest](w, r, h.cfg.MaxBodyBytes)
	if err != nil {
		return err
	}
	ws, role, err := h.wsSvc.AcceptInvitation(r.Context(), req.Token, id)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"joined":    true,
		"workspace": ws,
		"role":      role,
	})
	return nil
}

func (h *WorkspaceHandler) DeclineInvitation(w http.ResponseWriter, r *http.Request) error {
	req, err := httpx.DecodeAndValidate[dto.DeclineInvitationRequest](w, r, h.cfg.MaxBodyBytes)
	if err != nil {
		return err
	}
	if err := h.wsSvc.DeclineInvitation(r.Context(), req.Token); err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"declined": true})
	return nil
}

func (h *WorkspaceHandler) ListMembers(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	members, err := h.wsSvc.ListMembers(r.Context(), chi.URLParam(r, "workspaceId"), id.ClerkUserID)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"members": members})
	return nil
}

func (h *WorkspaceHandler) UpdateMemberRole(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	req, err := httpx.DecodeAndValidate[dto.UpdateMemberRoleRequest](w, r, h.cfg.MaxBodyBytes)
	if err != nil {
		return err
	}
	m, err := h.wsSvc.UpdateMemberRole(r.Context(), chi.URLParam(r, "workspaceId"), chi.URLParam(r, "memberId"), id.ClerkUserID, req.Role)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"member": m})
	return nil
}

func (h *WorkspaceHandler) RemoveMember(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.wsSvc.RemoveMember(r.Context(), chi.URLParam(r, "workspaceId"), chi.URLParam(r, "memberId"), id.ClerkUserID); err != nil {
		return err
	}
	httpx.WriteNoContent(w)
	return nil
}

func (h *WorkspaceHandler) LeaveWorkspace(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if err := h.wsSvc.LeaveWorkspace(r.Context(), chi.URLParam(r, "workspaceId"), id.ClerkUserID); err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"left": true})
	return nil
}

func (h *WorkspaceHandler) TransferAdmin(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	req, err := httpx.DecodeAndValidate[dto.TransferAdminRequest](w, r, h.cfg.MaxBodyBytes)
	if err != nil {
		return err
	}
	ws, err := h.wsSvc.TransferAdmin(r.Context(), chi.URLParam(r, "workspaceId"), id.ClerkUserID, req.TargetUserID, req.ConfirmSlug)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"transferred": true, "workspace": ws})
	return nil
}

func (h *WorkspaceHandler) ListAuditLogs(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	limit, offset := httpx.ParseOffsetPage(r, 20, 100)
	logs, err := h.wsSvc.ListAuditLogs(r.Context(), chi.URLParam(r, "workspaceId"), id.ClerkUserID, limit, offset)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"logs":   logs,
		"total":  len(logs),
		"limit":  limit,
		"offset": offset,
	})
	return nil
}
