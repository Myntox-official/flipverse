package repository

import (
	"context"
	"slices"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
)

// WorkspaceSummary combines a workspace with the caller's role and seat usage.
type WorkspaceSummary struct {
	Workspace      domain.Workspace `json:"workspace"`
	Role           domain.Role      `json:"role"`
	ActiveSeats    int              `json:"activeSeats"`
	PendingInvites int              `json:"pendingInvites"`
}

// WorkspaceRepo encapsulates all SQL and in-memory persistence for workspaces, members, and invitations.
// ponytail: in-memory map+mutex fallback used when DATABASE_URL is unset, single-process only.
type WorkspaceRepo struct {
	txm         *postgres.TxManager
	mu          sync.Mutex
	workspaces  map[string]domain.Workspace
	members     map[string][]domain.WorkspaceMember
	invitations map[string]domain.Invitation
	byTokenHash map[string]string
}

// NewWorkspaceRepo constructs a WorkspaceRepo.
func NewWorkspaceRepo(txm *postgres.TxManager) *WorkspaceRepo {
	return &WorkspaceRepo{
		txm:         txm,
		workspaces:  make(map[string]domain.Workspace),
		members:     make(map[string][]domain.WorkspaceMember),
		invitations: make(map[string]domain.Invitation),
		byTokenHash: make(map[string]string),
	}
}

func (r *WorkspaceRepo) EnsurePersonal(ctx context.Context, userID, email, name string) (domain.Workspace, domain.WorkspaceMember, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		for _, ws := range r.workspaces {
			if ws.Type == domain.WorkspacePersonal && ws.OwnerUserID == userID && ws.DeletedAt == nil {
				for _, m := range r.members[ws.ID] {
					if m.UserID == userID {
						return ws, m, nil
					}
				}
			}
		}
		if name == "" {
			name = "Personal Workspace"
		}
		now := time.Now().UTC()
		ws := domain.Workspace{
			ID:                 util.NewUUIDv4(),
			Name:               name,
			Slug:               util.Slugify("personal-"+userID, "personal"),
			Type:               domain.WorkspacePersonal,
			Plan:               domain.PlanFree,
			OwnerUserID:        userID,
			SeatLimit:          1,
			SubscriptionStatus: domain.SubFree,
			CreatedAt:          now,
			UpdatedAt:          now,
		}
		m := domain.WorkspaceMember{
			ID:          util.NewUUIDv4(),
			WorkspaceID: ws.ID,
			UserID:      userID,
			Email:       strings.ToLower(strings.TrimSpace(email)),
			Role:        domain.RoleAdmin,
			Status:      domain.MemberActive,
			JoinedAt:    now,
		}
		r.workspaces[ws.ID] = ws
		r.members[ws.ID] = []domain.WorkspaceMember{m}
		return ws, m, nil
	}

	var ws domain.Workspace
	var typeStr, planStr, subStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, name, slug, type, plan, owner_user_id, seat_limit, subscription_status,
		       COALESCE(billing_customer_id,''), COALESCE(billing_subscription_id,''), current_period_end, created_at, updated_at
		FROM public.workspaces
		WHERE owner_user_id = $1 AND type = 'personal' AND deleted_at IS NULL
		LIMIT 1`,
		userID,
	).Scan(&ws.ID, &ws.Name, &ws.Slug, &typeStr, &planStr, &ws.OwnerUserID, &ws.SeatLimit, &subStr,
		&ws.BillingCustomerID, &ws.BillingSubscriptionID, &ws.CurrentPeriodEnd, &ws.CreatedAt, &ws.UpdatedAt)
	if err == nil {
		ws.Type = domain.WorkspaceType(typeStr)
		ws.Plan = domain.Plan(planStr)
		ws.SubscriptionStatus = domain.SubscriptionStatus(subStr)
		m, mErr := r.GetMember(ctx, ws.ID, userID)
		return ws, m, mErr
	}

	if name == "" {
		name = "Personal Workspace"
	}
	now := time.Now().UTC()
	ws = domain.Workspace{
		ID:                 util.NewUUIDv4(),
		Name:               name,
		Slug:               util.Slugify("personal-"+userID, "personal"),
		Type:               domain.WorkspacePersonal,
		Plan:               domain.PlanFree,
		OwnerUserID:        userID,
		SeatLimit:          1,
		SubscriptionStatus: domain.SubFree,
		CreatedAt:          now,
		UpdatedAt:          now,
	}
	if _, err := conn.Exec(ctx, `
		INSERT INTO public.workspaces (id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, created_at, updated_at)
		VALUES ($1, $2, $3, 'personal', 'free', $4, 1, 'free', $5, $5)
		ON CONFLICT DO NOTHING`,
		ws.ID, ws.Name, ws.Slug, userID, now,
	); err != nil {
		return domain.Workspace{}, domain.WorkspaceMember{}, postgres.MapError(err, "")
	}
	m := domain.WorkspaceMember{
		ID:          util.NewUUIDv4(),
		WorkspaceID: ws.ID,
		UserID:      userID,
		Email:       strings.ToLower(strings.TrimSpace(email)),
		Role:        domain.RoleAdmin,
		Status:      domain.MemberActive,
		JoinedAt:    now,
	}
	if _, err := conn.Exec(ctx, `
		INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at)
		VALUES ($1, $2, $3, $4, 'admin', 'active', $5)
		ON CONFLICT (workspace_id, user_id) DO NOTHING`,
		m.ID, ws.ID, userID, m.Email, now,
	); err != nil {
		return domain.Workspace{}, domain.WorkspaceMember{}, postgres.MapError(err, "")
	}
	return ws, m, nil
}

func (r *WorkspaceRepo) GetWorkspaceAndMember(ctx context.Context, workspaceID, userID string, forUpdate bool) (domain.Workspace, domain.WorkspaceMember, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		ws, ok := r.workspaces[workspaceID]
		if !ok || ws.DeletedAt != nil {
			return domain.Workspace{}, domain.WorkspaceMember{}, apperr.NotFound("Workspace not found.")
		}
		for _, m := range r.members[workspaceID] {
			if m.UserID == userID {
				return ws, m, nil
			}
		}
		return domain.Workspace{}, domain.WorkspaceMember{}, apperr.NotFound("Workspace not found.")
	}

	lockClause := ""
	if forUpdate {
		lockClause = " FOR UPDATE"
	}
	var ws domain.Workspace
	var typeStr, planStr, subStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, name, slug, type, plan, owner_user_id, seat_limit, subscription_status,
		       COALESCE(billing_customer_id,''), COALESCE(billing_subscription_id,''), current_period_end, created_at, updated_at
		FROM public.workspaces
		WHERE id = $1 AND deleted_at IS NULL`+lockClause,
		workspaceID,
	).Scan(&ws.ID, &ws.Name, &ws.Slug, &typeStr, &planStr, &ws.OwnerUserID, &ws.SeatLimit, &subStr,
		&ws.BillingCustomerID, &ws.BillingSubscriptionID, &ws.CurrentPeriodEnd, &ws.CreatedAt, &ws.UpdatedAt)
	if err != nil {
		return domain.Workspace{}, domain.WorkspaceMember{}, postgres.MapError(err, "Workspace not found.")
	}
	ws.Type = domain.WorkspaceType(typeStr)
	ws.Plan = domain.Plan(planStr)
	ws.SubscriptionStatus = domain.SubscriptionStatus(subStr)

	m, err := r.GetMember(ctx, workspaceID, userID)
	if err != nil {
		return domain.Workspace{}, domain.WorkspaceMember{}, apperr.NotFound("Workspace not found.")
	}
	return ws, m, nil
}

func (r *WorkspaceRepo) GetMember(ctx context.Context, workspaceID, userID string) (domain.WorkspaceMember, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		for _, m := range r.members[workspaceID] {
			if m.UserID == userID {
				return m, nil
			}
		}
		return domain.WorkspaceMember{}, apperr.NotFound("Member not found.")
	}

	var m domain.WorkspaceMember
	var roleStr, statusStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, workspace_id::text, user_id, COALESCE(email,''), role, status, joined_at, COALESCE(invited_by,'')
		FROM public.workspace_members
		WHERE workspace_id = $1 AND user_id = $2`,
		workspaceID, userID,
	).Scan(&m.ID, &m.WorkspaceID, &m.UserID, &m.Email, &roleStr, &statusStr, &m.JoinedAt, &m.InvitedBy)
	if err != nil {
		return domain.WorkspaceMember{}, postgres.MapError(err, "Member not found.")
	}
	m.Role = domain.Role(roleStr)
	m.Status = domain.MemberStatus(statusStr)
	return m, nil
}

func (r *WorkspaceRepo) ListForUser(ctx context.Context, userID string) ([]WorkspaceSummary, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		out := make([]WorkspaceSummary, 0)
		for _, ws := range r.workspaces {
			if ws.DeletedAt != nil {
				continue
			}
			for _, m := range r.members[ws.ID] {
				if m.UserID == userID && m.Status == domain.MemberActive {
					active, pending := r.seatUsageMemLocked(ws.ID)
					out = append(out, WorkspaceSummary{
						Workspace:      ws,
						Role:           m.Role,
						ActiveSeats:    active,
						PendingInvites: pending,
					})
					break
				}
			}
		}
		return out, nil
	}

	rows, err := conn.Query(ctx, `
		SELECT w.id::text, w.name, w.slug, w.type, w.plan, w.owner_user_id, w.seat_limit, w.subscription_status,
		       COALESCE(w.billing_customer_id,''), COALESCE(w.billing_subscription_id,''), w.current_period_end, w.created_at, w.updated_at,
		       wm.role,
		       (SELECT count(*) FROM public.workspace_members m2 WHERE m2.workspace_id = w.id AND m2.status = 'active')::int,
		       (SELECT count(*) FROM public.organization_invitations oi WHERE oi.workspace_id = w.id AND oi.status = 'pending' AND oi.expires_at > now())::int
		FROM public.workspaces w
		JOIN public.workspace_members wm ON wm.workspace_id = w.id
		WHERE wm.user_id = $1 AND wm.status = 'active' AND w.deleted_at IS NULL
		ORDER BY w.created_at ASC`,
		userID,
	)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()

	out := make([]WorkspaceSummary, 0)
	for rows.Next() {
		var s WorkspaceSummary
		var typeStr, planStr, subStr, roleStr string
		if err := rows.Scan(
			&s.Workspace.ID, &s.Workspace.Name, &s.Workspace.Slug, &typeStr, &planStr, &s.Workspace.OwnerUserID,
			&s.Workspace.SeatLimit, &subStr, &s.Workspace.BillingCustomerID, &s.Workspace.BillingSubscriptionID,
			&s.Workspace.CurrentPeriodEnd, &s.Workspace.CreatedAt, &s.Workspace.UpdatedAt,
			&roleStr, &s.ActiveSeats, &s.PendingInvites,
		); err != nil {
			return nil, postgres.MapError(err, "")
		}
		s.Workspace.Type = domain.WorkspaceType(typeStr)
		s.Workspace.Plan = domain.Plan(planStr)
		s.Workspace.SubscriptionStatus = domain.SubscriptionStatus(subStr)
		s.Role = domain.Role(roleStr)
		out = append(out, s)
	}
	return out, postgres.MapError(rows.Err(), "")
}

func (r *WorkspaceRepo) seatUsageMemLocked(workspaceID string) (active, pending int) {
	for _, m := range r.members[workspaceID] {
		if m.Status == domain.MemberActive {
			active++
		}
	}
	now := time.Now().UTC()
	for id, inv := range r.invitations {
		if inv.WorkspaceID == workspaceID && inv.Status == domain.InvitePending {
			if now.After(inv.ExpiresAt) {
				inv.Status = domain.InviteExpired
				r.invitations[id] = inv
				continue
			}
			pending++
		}
	}
	return active, pending
}

func (r *WorkspaceRepo) SeatUsage(ctx context.Context, workspaceID string) (active, pending int, err error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		a, p := r.seatUsageMemLocked(workspaceID)
		return a, p, nil
	}
	err = conn.QueryRow(ctx, `
		SELECT
		  (SELECT count(*) FROM public.workspace_members WHERE workspace_id = $1 AND status = 'active')::int,
		  (SELECT count(*) FROM public.organization_invitations WHERE workspace_id = $1 AND status = 'pending' AND expires_at > now())::int`,
		workspaceID,
	).Scan(&active, &pending)
	return active, pending, postgres.MapError(err, "")
}

func (r *WorkspaceRepo) SaveWorkspace(ctx context.Context, ws domain.Workspace, initialAdmin *domain.WorkspaceMember) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		r.workspaces[ws.ID] = ws
		if initialAdmin != nil {
			r.members[ws.ID] = []domain.WorkspaceMember{*initialAdmin}
		}
		return nil
	}
	if _, err := conn.Exec(ctx, `
		INSERT INTO public.workspaces (id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, billing_customer_id, billing_subscription_id, created_at, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		ON CONFLICT (id) DO UPDATE SET
		  name = EXCLUDED.name,
		  plan = EXCLUDED.plan,
		  owner_user_id = EXCLUDED.owner_user_id,
		  seat_limit = EXCLUDED.seat_limit,
		  subscription_status = EXCLUDED.subscription_status,
		  updated_at = EXCLUDED.updated_at`,
		ws.ID, ws.Name, ws.Slug, string(ws.Type), string(ws.Plan), ws.OwnerUserID, ws.SeatLimit,
		string(ws.SubscriptionStatus), ws.BillingCustomerID, ws.BillingSubscriptionID, ws.CreatedAt, ws.UpdatedAt,
	); err != nil {
		return postgres.MapError(err, "")
	}
	if initialAdmin != nil {
		if _, err := conn.Exec(ctx, `
			INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7)
			ON CONFLICT (workspace_id, user_id) DO NOTHING`,
			initialAdmin.ID, initialAdmin.WorkspaceID, initialAdmin.UserID, initialAdmin.Email,
			string(initialAdmin.Role), string(initialAdmin.Status), initialAdmin.JoinedAt,
		); err != nil {
			return postgres.MapError(err, "")
		}
	}
	return nil
}

func (r *WorkspaceRepo) ListMembers(ctx context.Context, workspaceID string) ([]domain.WorkspaceMember, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		list := r.members[workspaceID]
		out := make([]domain.WorkspaceMember, len(list))
		copy(out, list)
		return out, nil
	}
	rows, err := conn.Query(ctx, `
		SELECT id::text, workspace_id::text, user_id, COALESCE(email,''), role, status, joined_at, COALESCE(invited_by,'')
		FROM public.workspace_members
		WHERE workspace_id = $1
		ORDER BY joined_at ASC`,
		workspaceID,
	)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()
	out := make([]domain.WorkspaceMember, 0)
	for rows.Next() {
		var m domain.WorkspaceMember
		var roleStr, statusStr string
		if err := rows.Scan(&m.ID, &m.WorkspaceID, &m.UserID, &m.Email, &roleStr, &statusStr, &m.JoinedAt, &m.InvitedBy); err != nil {
			return nil, postgres.MapError(err, "")
		}
		m.Role = domain.Role(roleStr)
		m.Status = domain.MemberStatus(statusStr)
		out = append(out, m)
	}
	return out, postgres.MapError(rows.Err(), "")
}

func (r *WorkspaceRepo) UpdateMemberRole(ctx context.Context, workspaceID, memberOrUserID string, newRole domain.Role) (domain.WorkspaceMember, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		list := r.members[workspaceID]
		for i := range list {
			if list[i].ID == memberOrUserID || list[i].UserID == memberOrUserID {
				if list[i].Role == domain.RoleAdmin {
					return domain.WorkspaceMember{}, apperr.Conflict(apperr.CodeAdminTransferReq, "Cannot demote the sole organization admin. Use transfer-admin first.")
				}
				list[i].Role = newRole
				r.members[workspaceID] = list
				return list[i], nil
			}
		}
		return domain.WorkspaceMember{}, apperr.NotFound("Member not found.")
	}

	var m domain.WorkspaceMember
	var roleStr, statusStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, workspace_id::text, user_id, COALESCE(email,''), role, status, joined_at, COALESCE(invited_by,'')
		FROM public.workspace_members
		WHERE workspace_id = $1 AND (id::text = $2 OR user_id = $2)
		LIMIT 1`, workspaceID, memberOrUserID,
	).Scan(&m.ID, &m.WorkspaceID, &m.UserID, &m.Email, &roleStr, &statusStr, &m.JoinedAt, &m.InvitedBy)
	if err != nil {
		return domain.WorkspaceMember{}, postgres.MapError(err, "Member not found.")
	}
	m.Role = domain.Role(roleStr)
	m.Status = domain.MemberStatus(statusStr)
	if m.Role == domain.RoleAdmin {
		return domain.WorkspaceMember{}, apperr.Conflict(apperr.CodeAdminTransferReq, "Cannot demote the sole organization admin. Use transfer-admin first.")
	}
	if _, err := conn.Exec(ctx, `UPDATE public.workspace_members SET role = $3 WHERE id = $1 AND workspace_id = $2`, m.ID, workspaceID, string(newRole)); err != nil {
		return domain.WorkspaceMember{}, postgres.MapError(err, "")
	}
	m.Role = newRole
	return m, nil
}

func (r *WorkspaceRepo) RemoveMember(ctx context.Context, workspaceID, memberOrUserID string, _ bool) (string, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		list := r.members[workspaceID]
		for i := range list {
			if list[i].ID == memberOrUserID || list[i].UserID == memberOrUserID {
				if list[i].Role == domain.RoleAdmin {
					return "", apperr.Conflict(apperr.CodeAdminTransferReq, "Sole organization admin must transfer ownership before leaving or removal.")
				}
				uid := list[i].UserID
				r.members[workspaceID] = slices.Delete(list, i, i+1)
				return uid, nil
			}
		}
		return "", apperr.NotFound("Member not found.")
	}

	var mID, uid, roleStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, user_id, role
		FROM public.workspace_members
		WHERE workspace_id = $1 AND (id::text = $2 OR user_id = $2)
		LIMIT 1`, workspaceID, memberOrUserID,
	).Scan(&mID, &uid, &roleStr)
	if err != nil {
		return "", postgres.MapError(err, "Member not found.")
	}
	if domain.Role(roleStr) == domain.RoleAdmin {
		return "", apperr.Conflict(apperr.CodeAdminTransferReq, "Sole organization admin must transfer ownership before leaving or removal.")
	}
	_, err = conn.Exec(ctx, `DELETE FROM public.workspace_members WHERE id = $1 AND workspace_id = $2`, mID, workspaceID)
	return uid, postgres.MapError(err, "")
}

func (r *WorkspaceRepo) TransferAdmin(ctx context.Context, workspaceID, currentAdminID, targetUserID string) (domain.Workspace, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		ws, ok := r.workspaces[workspaceID]
		if !ok {
			return domain.Workspace{}, apperr.NotFound("Workspace not found.")
		}
		list := r.members[workspaceID]
		adminIdx, targetIdx := -1, -1
		for i := range list {
			if list[i].UserID == currentAdminID && list[i].Role == domain.RoleAdmin {
				adminIdx = i
			}
			if list[i].UserID == targetUserID && list[i].Status == domain.MemberActive {
				targetIdx = i
			}
		}
		if adminIdx == -1 || targetIdx == -1 {
			return domain.Workspace{}, apperr.NotFound("Target active member not found in organization.")
		}
		list[adminIdx].Role = domain.RoleEditor
		list[targetIdx].Role = domain.RoleAdmin
		ws.OwnerUserID = targetUserID
		ws.UpdatedAt = time.Now().UTC()
		r.members[workspaceID] = list
		r.workspaces[workspaceID] = ws
		return ws, nil
	}

	if _, err := conn.Exec(ctx, `UPDATE public.workspace_members SET role = 'editor' WHERE workspace_id = $1 AND user_id = $2 AND role = 'admin'`, workspaceID, currentAdminID); err != nil {
		return domain.Workspace{}, postgres.MapError(err, "")
	}
	tag, err := conn.Exec(ctx, `UPDATE public.workspace_members SET role = 'admin' WHERE workspace_id = $1 AND user_id = $2 AND status = 'active'`, workspaceID, targetUserID)
	if err != nil {
		return domain.Workspace{}, postgres.MapError(err, "")
	}
	if tag.RowsAffected() == 0 {
		return domain.Workspace{}, apperr.NotFound("Target active member not found in organization.")
	}
	if _, err := conn.Exec(ctx, `UPDATE public.workspaces SET owner_user_id = $2, updated_at = now() WHERE id = $1`, workspaceID, targetUserID); err != nil {
		return domain.Workspace{}, postgres.MapError(err, "")
	}
	ws, _, err := r.GetWorkspaceAndMember(ctx, workspaceID, targetUserID, false)
	return ws, err
}

func (r *WorkspaceRepo) CreateInvitation(ctx context.Context, inv domain.Invitation) (domain.Invitation, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		for _, m := range r.members[inv.WorkspaceID] {
			if strings.EqualFold(m.Email, inv.Email) && m.Status == domain.MemberActive {
				return domain.Invitation{}, apperr.Conflict(apperr.CodeAlreadyMember, "User is already an active member of this organization.")
			}
		}
		for _, existing := range r.invitations {
			if existing.WorkspaceID == inv.WorkspaceID && strings.EqualFold(existing.Email, inv.Email) && existing.Status == domain.InvitePending {
				return domain.Invitation{}, apperr.Conflict(apperr.CodeInvitePending, "A pending invitation already exists for this email.")
			}
		}
		r.invitations[inv.ID] = inv
		r.byTokenHash[inv.TokenHash] = inv.ID
		return inv, nil
	}

	var memberExists bool
	if err := conn.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM public.workspace_members WHERE workspace_id = $1 AND lower(email) = lower($2) AND status = 'active')`, inv.WorkspaceID, inv.Email).Scan(&memberExists); err != nil {
		return domain.Invitation{}, postgres.MapError(err, "")
	}
	if memberExists {
		return domain.Invitation{}, apperr.Conflict(apperr.CodeAlreadyMember, "User is already an active member of this organization.")
	}

	var pendingExists bool
	if err := conn.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM public.organization_invitations WHERE workspace_id = $1 AND lower(email) = lower($2) AND status = 'pending' AND expires_at > now())`, inv.WorkspaceID, inv.Email).Scan(&pendingExists); err != nil {
		return domain.Invitation{}, postgres.MapError(err, "")
	}
	if pendingExists {
		return domain.Invitation{}, apperr.Conflict(apperr.CodeInvitePending, "A pending invitation already exists for this email.")
	}

	_, err := conn.Exec(ctx, `
		INSERT INTO public.organization_invitations (id, workspace_id, email, role, token_hash, status, invited_by, expires_at, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		inv.ID, inv.WorkspaceID, inv.Email, string(inv.Role), inv.TokenHash, string(inv.Status), inv.InvitedBy, inv.ExpiresAt, inv.CreatedAt,
	)
	if err != nil {
		return domain.Invitation{}, postgres.MapError(err, "")
	}
	return inv, nil
}

func (r *WorkspaceRepo) ListInvitations(ctx context.Context, workspaceID string) ([]domain.Invitation, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		_, _ = r.seatUsageMemLocked(workspaceID)
		out := make([]domain.Invitation, 0)
		for _, inv := range r.invitations {
			if inv.WorkspaceID == workspaceID {
				out = append(out, inv)
			}
		}
		return out, nil
	}
	rows, err := conn.Query(ctx, `
		SELECT id::text, workspace_id::text, email, role, token_hash, status, invited_by, expires_at, accepted_at, accepted_by_user_id, created_at
		FROM public.organization_invitations
		WHERE workspace_id = $1
		ORDER BY created_at DESC`,
		workspaceID,
	)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()
	out := make([]domain.Invitation, 0)
	for rows.Next() {
		var inv domain.Invitation
		var roleStr, statusStr string
		if err := rows.Scan(&inv.ID, &inv.WorkspaceID, &inv.Email, &roleStr, &inv.TokenHash, &statusStr, &inv.InvitedBy, &inv.ExpiresAt, &inv.AcceptedAt, &inv.AcceptedByUserID, &inv.CreatedAt); err != nil {
			return nil, postgres.MapError(err, "")
		}
		inv.Role = domain.Role(roleStr)
		inv.Status = domain.InviteStatus(statusStr)
		out = append(out, inv)
	}
	return out, postgres.MapError(rows.Err(), "")
}

func (r *WorkspaceRepo) GetInvitationByID(ctx context.Context, workspaceID, inviteID string) (domain.Invitation, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		inv, ok := r.invitations[inviteID]
		if !ok || inv.WorkspaceID != workspaceID {
			return domain.Invitation{}, apperr.NotFound("Invitation not found.")
		}
		return inv, nil
	}
	var inv domain.Invitation
	var roleStr, statusStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, workspace_id::text, email, role, token_hash, status, invited_by, expires_at, accepted_at, accepted_by_user_id, created_at
		FROM public.organization_invitations
		WHERE id = $1 AND workspace_id = $2`,
		inviteID, workspaceID,
	).Scan(&inv.ID, &inv.WorkspaceID, &inv.Email, &roleStr, &inv.TokenHash, &statusStr, &inv.InvitedBy, &inv.ExpiresAt, &inv.AcceptedAt, &inv.AcceptedByUserID, &inv.CreatedAt)
	if err != nil {
		return domain.Invitation{}, postgres.MapError(err, "Invitation not found.")
	}
	inv.Role = domain.Role(roleStr)
	inv.Status = domain.InviteStatus(statusStr)
	return inv, nil
}

func (r *WorkspaceRepo) GetInvitationByTokenHash(ctx context.Context, tokenHash string) (domain.Invitation, string, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		id, ok := r.byTokenHash[tokenHash]
		if !ok {
			return domain.Invitation{}, "", apperr.New(404, apperr.CodeInvalidToken, "Invalid invitation link.")
		}
		inv := r.invitations[id]
		if inv.Status == domain.InvitePending && time.Now().UTC().After(inv.ExpiresAt) {
			inv.Status = domain.InviteExpired
			r.invitations[id] = inv
		}
		orgName := "Enterprise Organization"
		if ws, exists := r.workspaces[inv.WorkspaceID]; exists {
			orgName = ws.Name
		}
		return inv, orgName, nil
	}
	var inv domain.Invitation
	var roleStr, statusStr, orgName string
	err := conn.QueryRow(ctx, `
		SELECT oi.id::text, oi.workspace_id::text, oi.email, oi.role, oi.token_hash, oi.status, oi.invited_by, oi.expires_at, oi.accepted_at, oi.accepted_by_user_id, oi.created_at, w.name
		FROM public.organization_invitations oi
		JOIN public.workspaces w ON w.id = oi.workspace_id
		WHERE oi.token_hash = $1`,
		tokenHash,
	).Scan(&inv.ID, &inv.WorkspaceID, &inv.Email, &roleStr, &inv.TokenHash, &statusStr, &inv.InvitedBy, &inv.ExpiresAt, &inv.AcceptedAt, &inv.AcceptedByUserID, &inv.CreatedAt, &orgName)
	if err != nil {
		return domain.Invitation{}, "", apperr.New(404, apperr.CodeInvalidToken, "Invalid invitation link.")
	}
	inv.Role = domain.Role(roleStr)
	inv.Status = domain.InviteStatus(statusStr)
	if inv.Status == domain.InvitePending && time.Now().UTC().After(inv.ExpiresAt) {
		inv.Status = domain.InviteExpired
	}
	return inv, orgName, nil
}

func (r *WorkspaceRepo) RotateInvitationToken(ctx context.Context, workspaceID, inviteID, newHash string, newExp time.Time) (domain.Invitation, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		inv, ok := r.invitations[inviteID]
		if !ok || inv.WorkspaceID != workspaceID {
			return domain.Invitation{}, apperr.NotFound("Invitation not found.")
		}
		if inv.Status == domain.InviteAccepted {
			return domain.Invitation{}, apperr.Conflict(apperr.CodeConflict, "Invitation already accepted.")
		}
		delete(r.byTokenHash, inv.TokenHash)
		inv.TokenHash = newHash
		inv.Status = domain.InvitePending
		inv.ExpiresAt = newExp
		r.invitations[inviteID] = inv
		r.byTokenHash[newHash] = inv.ID
		return inv, nil
	}
	inv, err := r.GetInvitationByID(ctx, workspaceID, inviteID)
	if err != nil {
		return domain.Invitation{}, err
	}
	if inv.Status == domain.InviteAccepted {
		return domain.Invitation{}, apperr.Conflict(apperr.CodeConflict, "Invitation already accepted.")
	}
	_, err = conn.Exec(ctx, `
		UPDATE public.organization_invitations SET token_hash = $3, status = 'pending', expires_at = $4
		WHERE id = $1 AND workspace_id = $2`,
		inviteID, workspaceID, newHash, newExp,
	)
	if err != nil {
		return domain.Invitation{}, postgres.MapError(err, "")
	}
	inv.TokenHash = newHash
	inv.Status = domain.InvitePending
	inv.ExpiresAt = newExp
	return inv, nil
}

func (r *WorkspaceRepo) UpdateInvitationStatus(ctx context.Context, inviteID string, status domain.InviteStatus, acceptedBy *string) error {
	now := time.Now().UTC()
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		if inv, ok := r.invitations[inviteID]; ok {
			inv.Status = status
			if status == domain.InviteAccepted {
				inv.AcceptedAt = &now
				inv.AcceptedByUserID = acceptedBy
			}
			r.invitations[inviteID] = inv
		}
		return nil
	}
	if status == domain.InviteAccepted {
		_, err := conn.Exec(ctx, `UPDATE public.organization_invitations SET status = 'accepted', accepted_at = $2, accepted_by_user_id = $3 WHERE id = $1`, inviteID, now, acceptedBy)
		return postgres.MapError(err, "")
	}
	_, err := conn.Exec(ctx, `UPDATE public.organization_invitations SET status = $2 WHERE id = $1`, inviteID, string(status))
	return postgres.MapError(err, "")
}

func (r *WorkspaceRepo) AddMember(ctx context.Context, m domain.WorkspaceMember) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		for _, existing := range r.members[m.WorkspaceID] {
			if existing.UserID == m.UserID {
				return apperr.Conflict(apperr.CodeAlreadyMember, "Already a member.")
			}
		}
		r.members[m.WorkspaceID] = append(r.members[m.WorkspaceID], m)
		return nil
	}
	_, err := conn.Exec(ctx, `
		INSERT INTO public.workspace_members (id, workspace_id, user_id, email, role, status, joined_at, invited_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
		m.ID, m.WorkspaceID, m.UserID, m.Email, string(m.Role), string(m.Status), m.JoinedAt, m.InvitedBy,
	)
	return postgres.MapError(err, "")
}

// GetWorkspaceByID fetches a workspace directly (used during invite acceptance before membership exists).
func (r *WorkspaceRepo) GetWorkspaceByID(ctx context.Context, workspaceID string) (domain.Workspace, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		ws, ok := r.workspaces[workspaceID]
		if !ok || ws.DeletedAt != nil {
			return domain.Workspace{}, apperr.NotFound("Workspace not found.")
		}
		return ws, nil
	}
	var ws domain.Workspace
	var typeStr, planStr, subStr string
	err := conn.QueryRow(ctx, `
		SELECT id::text, name, slug, type, plan, owner_user_id, seat_limit, subscription_status,
		       COALESCE(billing_customer_id,''), COALESCE(billing_subscription_id,''), current_period_end, created_at, updated_at
		FROM public.workspaces
		WHERE id = $1 AND deleted_at IS NULL`,
		workspaceID,
	).Scan(&ws.ID, &ws.Name, &ws.Slug, &typeStr, &planStr, &ws.OwnerUserID, &ws.SeatLimit, &subStr,
		&ws.BillingCustomerID, &ws.BillingSubscriptionID, &ws.CurrentPeriodEnd, &ws.CreatedAt, &ws.UpdatedAt)
	if err != nil {
		return domain.Workspace{}, postgres.MapError(err, "Workspace not found.")
	}
	ws.Type = domain.WorkspaceType(typeStr)
	ws.Plan = domain.Plan(planStr)
	ws.SubscriptionStatus = domain.SubscriptionStatus(subStr)
	return ws, nil
}

// EnsureEnterpriseForOrg upserts an Enterprise workspace mapped to a Clerk organization ID without overwriting billing state.
func (r *WorkspaceRepo) EnsureEnterpriseForOrg(ctx context.Context, clerkOrgID, name, slug, ownerUserID string) (domain.Workspace, bool, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		for _, ws := range r.workspaces {
			if ws.Slug == slug && ws.DeletedAt == nil {
				ws.Name = name
				ws.UpdatedAt = time.Now().UTC()
				r.workspaces[ws.ID] = ws
				return ws, false, nil
			}
		}
		now := time.Now().UTC()
		ws := domain.Workspace{
			ID:                 util.NewUUIDv4(),
			Name:               name,
			Slug:               slug,
			Type:               domain.WorkspaceEnterprise,
			Plan:               domain.PlanEnterprise,
			OwnerUserID:        ownerUserID,
			SeatLimit:          25,
			SubscriptionStatus: domain.SubActive,
			CreatedAt:          now,
			UpdatedAt:          now,
		}
		r.workspaces[ws.ID] = ws
		return ws, true, nil
	}

	var wsID string
	err := conn.QueryRow(ctx, `
		INSERT INTO public.workspaces (id, name, slug, type, plan, owner_user_id, seat_limit, subscription_status, clerk_org_id)
		VALUES (gen_random_uuid(), $1, $2, 'enterprise', 'enterprise', $3, 25, 'active', $4)
		ON CONFLICT (clerk_org_id) WHERE clerk_org_id IS NOT NULL AND deleted_at IS NULL
		DO UPDATE SET
		  name       = EXCLUDED.name,
		  slug       = EXCLUDED.slug,
		  updated_at = now()
		RETURNING id::text`,
		name, slug, ownerUserID, clerkOrgID,
	).Scan(&wsID)
	if err != nil {
		return domain.Workspace{}, false, postgres.MapError(err, "")
	}
	ws, err := r.GetWorkspaceByID(ctx, wsID)
	return ws, true, err
}

// SoftDeleteByClerkOrgID marks the Clerk-synced workspace deleted and suspends its memberships.
func (r *WorkspaceRepo) SoftDeleteByClerkOrgID(ctx context.Context, clerkOrgID string) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		return nil
	}
	if _, err := conn.Exec(ctx, `
		UPDATE public.workspace_members wm
		SET status = 'suspended'
		FROM public.workspaces w
		WHERE wm.workspace_id = w.id AND w.clerk_org_id = $1`,
		clerkOrgID,
	); err != nil {
		return postgres.MapError(err, "")
	}
	_, err := conn.Exec(ctx,
		`UPDATE public.workspaces SET deleted_at = now(), updated_at = now() WHERE clerk_org_id = $1 AND deleted_at IS NULL`,
		clerkOrgID,
	)
	return postgres.MapError(err, "")
}

// SyncClerkMembership upserts a Clerk organizationMembership into workspace_members.
func (r *WorkspaceRepo) SyncClerkMembership(ctx context.Context, clerkOrgID, userID, email string, role domain.Role) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		return nil
	}
	_, err := conn.Exec(ctx, `
		INSERT INTO public.workspace_members (workspace_id, user_id, email, role, status)
		SELECT w.id, $2, NULLIF($3, ''), $4, 'active'
		FROM public.workspaces w
		WHERE w.clerk_org_id = $1 AND w.deleted_at IS NULL
		ON CONFLICT (workspace_id, user_id) DO UPDATE SET
		  email  = COALESCE(NULLIF(EXCLUDED.email, ''), public.workspace_members.email),
		  role   = EXCLUDED.role,
		  status = 'active'`,
		clerkOrgID, userID, email, string(role),
	)
	return postgres.MapError(err, "")
}

// RevokeClerkMembership suspends a member's access when removed from a Clerk organization.
func (r *WorkspaceRepo) RevokeClerkMembership(ctx context.Context, clerkOrgID, userID string) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		return nil
	}
	_, err := conn.Exec(ctx, `
		UPDATE public.workspace_members wm
		SET status = 'suspended'
		FROM public.workspaces w
		WHERE wm.workspace_id = w.id AND w.clerk_org_id = $1 AND wm.user_id = $2`,
		clerkOrgID, userID,
	)
	return postgres.MapError(err, "")
}
