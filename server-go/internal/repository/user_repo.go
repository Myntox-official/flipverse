package repository

import (
	"context"
	"sync"
	"time"

	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
)

// UserRepo manages user profiles in Neon Postgres (with in-memory fallback when pool is nil).
type UserRepo struct {
	txm   *postgres.TxManager
	mu    sync.RWMutex
	users map[string]domain.User
}

// NewUserRepo constructs a UserRepo.
func NewUserRepo(txm *postgres.TxManager) *UserRepo {
	return &UserRepo{
		txm:   txm,
		users: make(map[string]domain.User),
	}
}

// GetByID fetches a user profile by Clerk user ID.
func (r *UserRepo) GetByID(ctx context.Context, userID string) (domain.User, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		u, ok := r.users[userID]
		r.mu.RUnlock()
		if !ok {
			return domain.User{}, postgres.MapError(nil, "User not found.")
		}
		return u, nil
	}

	var u domain.User
	var roleStr, planStr string
	err := conn.QueryRow(ctx, `
		SELECT id, COALESCE(email, ''), COALESCE(full_name, ''), role, plan_tier,
		       is_suspended, ebooks_generated_count, billing_status, created_at, updated_at
		FROM public.profiles
		WHERE id = $1 AND deleted_at IS NULL`,
		userID,
	).Scan(&u.ID, &u.Email, &u.Name, &roleStr, &planStr, &u.IsSuspended, &u.EbooksGeneratedCount, &u.BillingStatus, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return domain.User{}, postgres.MapError(err, "User not found.")
	}
	u.Role = domain.Role(roleStr)
	u.Plan = domain.Plan(planStr)
	return u, nil
}

// UpsertFromWebhook performs an idempotent UPSERT guarded by updated_at so stale events never overwrite newer state.
func (r *UserRepo) UpsertFromWebhook(ctx context.Context, userID, email, name string, updatedAt time.Time) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		existing, ok := r.users[userID]
		if ok && existing.UpdatedAt.After(updatedAt) {
			return nil
		}
		if !ok {
			existing = domain.User{
				ID:            userID,
				Role:          domain.RoleViewer,
				Plan:          domain.PlanFree,
				BillingStatus: "free",
				CreatedAt:     updatedAt,
			}
		}
		existing.Email = email
		existing.Name = name
		existing.UpdatedAt = updatedAt
		r.users[userID] = existing
		return nil
	}

	_, err := conn.Exec(ctx, `
		INSERT INTO public.profiles (id, email, full_name, updated_at)
		VALUES ($1, NULLIF($2, ''), NULLIF($3, ''), $4)
		ON CONFLICT (id) DO UPDATE SET
		  email = COALESCE(NULLIF(EXCLUDED.email, ''), public.profiles.email),
		  full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
		  updated_at = EXCLUDED.updated_at
		WHERE public.profiles.deleted_at IS NULL AND public.profiles.updated_at <= EXCLUDED.updated_at`,
		userID, email, name, updatedAt,
	)
	return postgres.MapError(err, "")
}

// SuspendOrDeleteUser marks a profile suspended and deletes owned data when requested.
func (r *UserRepo) SuspendUser(ctx context.Context, userID string) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		if u, ok := r.users[userID]; ok {
			u.IsSuspended = true
			r.users[userID] = u
		}
		r.mu.Unlock()
		return nil
	}
	_, err := conn.Exec(ctx, `UPDATE public.profiles SET is_suspended = true, updated_at = now() WHERE id = $1 AND deleted_at IS NULL`, userID)
	return postgres.MapError(err, "")
}

// DeleteAccountCascade deletes a user's owned resources, memberships, personal workspaces, and profile inside a transaction.
func (r *UserRepo) DeleteAccountCascade(ctx context.Context, userID string) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		delete(r.users, userID)
		r.mu.Unlock()
		return nil
	}
	queries := []string{
		`DELETE FROM public.privacy_exports WHERE user_id = $1`,
		`DELETE FROM public.flipbooks WHERE user_id = $1`,
		`DELETE FROM public.workspace_members WHERE user_id = $1`,
		`DELETE FROM public.workspaces WHERE owner_user_id = $1 AND type = 'personal'`,
		`DELETE FROM public.organizations WHERE admin_user_id = $1`,
		`DELETE FROM public.profiles WHERE id = $1`,
	}
	for _, q := range queries {
		if _, err := conn.Exec(ctx, q, userID); err != nil {
			return postgres.MapError(err, "")
		}
	}
	return nil
}
