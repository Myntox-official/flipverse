package repository

import (
	"context"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
)

// UserRepo manages user profiles in Neon Postgres (with in-memory fallback when pool is nil).
type UserRepo struct {
	txm          *postgres.TxManager
	mu           sync.RWMutex
	users        map[string]domain.User
	invMu        sync.RWMutex
	onInvalidate func(userID string)
}

// SetInvalidator registers a callback invoked whenever a user's profile or suspension state changes.
func (r *UserRepo) SetInvalidator(fn func(userID string)) {
	r.invMu.Lock()
	r.onInvalidate = fn
	r.invMu.Unlock()
}

func (r *UserRepo) invalidate(userID string) {
	if userID == "" {
		return
	}
	r.invMu.RLock()
	fn := r.onInvalidate
	r.invMu.RUnlock()
	if fn != nil {
		fn(userID)
	}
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
	_, err := r.UpsertClerkIdentity(ctx, userID, email, name, "", false, updatedAt)
	return err
}

// UpsertClerkIdentity syncs Clerk-owned identity fields without overwriting Neon-owned entitlements (plan, role, status).
// Returns applied=false when a newer clerk_updated_at already exists or the user is soft-deleted.
func (r *UserRepo) UpsertClerkIdentity(ctx context.Context, userID, email, name, avatarURL string, emailVerified bool, clerkUpdatedAt time.Time) (bool, error) {
	normEmail := strings.ToLower(strings.TrimSpace(email))
	normName := strings.TrimSpace(name)
	normAvatar := strings.TrimSpace(avatarURL)
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		existing, ok := r.users[userID]
		if ok && existing.UpdatedAt.After(clerkUpdatedAt) {
			r.mu.Unlock()
			return false, nil
		}
		if !ok {
			existing = domain.User{
				ID:            userID,
				Role:          domain.RoleViewer,
				Plan:          domain.PlanFree,
				BillingStatus: "free",
				CreatedAt:     clerkUpdatedAt,
			}
		}
		if normEmail != "" {
			existing.Email = normEmail
		}
		if normName != "" {
			existing.Name = normName
		}
		existing.UpdatedAt = clerkUpdatedAt
		r.users[userID] = existing
		r.mu.Unlock()
		r.invalidate(userID)
		return true, nil
	}

	tag, err := conn.Exec(ctx, `
		INSERT INTO public.profiles (id, email, full_name, avatar_url, email_verified, clerk_updated_at, last_synced_at, updated_at)
		VALUES ($1, NULLIF($2, ''), NULLIF($3, ''), NULLIF($4, ''), $5, $6, now(), $6)
		ON CONFLICT (id) DO UPDATE SET
		  email          = COALESCE(NULLIF(EXCLUDED.email, ''), public.profiles.email),
		  full_name      = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
		  avatar_url     = COALESCE(NULLIF(EXCLUDED.avatar_url, ''), public.profiles.avatar_url),
		  email_verified = public.profiles.email_verified OR EXCLUDED.email_verified,
		  clerk_updated_at = EXCLUDED.clerk_updated_at,
		  last_synced_at = now(),
		  updated_at     = EXCLUDED.updated_at
		WHERE public.profiles.deleted_at IS NULL
		  AND (public.profiles.clerk_updated_at IS NULL OR public.profiles.clerk_updated_at <= EXCLUDED.clerk_updated_at)`,
		userID, normEmail, normName, normAvatar, emailVerified, clerkUpdatedAt,
	)
	if err != nil {
		return false, postgres.MapError(err, "")
	}
	if tag.RowsAffected() > 0 {
		r.invalidate(userID)
		return true, nil
	}
	return false, nil
}

// SoftDeleteUser soft-deletes a Clerk-deleted user and revokes active workspace memberships.
func (r *UserRepo) SoftDeleteUser(ctx context.Context, userID string) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		if u, ok := r.users[userID]; ok {
			u.IsSuspended = true
			r.users[userID] = u
		}
		r.mu.Unlock()
		r.invalidate(userID)
		return nil
	}
	if _, err := conn.Exec(ctx,
		`UPDATE public.profiles SET deleted_at = now(), is_suspended = true, last_synced_at = now(), updated_at = now() WHERE id = $1 AND deleted_at IS NULL`,
		userID,
	); err != nil {
		return postgres.MapError(err, "")
	}
	if _, err := conn.Exec(ctx,
		`UPDATE public.workspace_members SET status = 'suspended' WHERE user_id = $1 AND status = 'active'`,
		userID,
	); err != nil {
		return postgres.MapError(err, "")
	}
	r.invalidate(userID)
	return nil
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
		r.invalidate(userID)
		return nil
	}
	if _, err := conn.Exec(ctx, `UPDATE public.profiles SET is_suspended = true, updated_at = now() WHERE id = $1 AND deleted_at IS NULL`, userID); err != nil {
		return postgres.MapError(err, "")
	}
	r.invalidate(userID)
	return nil
}

// GetUsageStats returns live active flipbook count and total storage bytes for a user from Neon Postgres.
func (r *UserRepo) GetUsageStats(ctx context.Context, userID string) (int, int64, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		if u, ok := r.users[userID]; ok {
			return u.EbooksGeneratedCount, 0, nil
		}
		return 0, 0, nil
	}
	var count int
	var totalBytes int64
	err := conn.QueryRow(ctx, `
		SELECT COUNT(*)::int, COALESCE(SUM(size_bytes), 0)::bigint
		FROM public.flipbooks
		WHERE user_id = $1 AND deleted_at IS NULL`, userID).Scan(&count, &totalBytes)
	if err != nil {
		return 0, 0, postgres.MapError(err, "")
	}
	return count, totalBytes, nil
}

// CollectOwnedR2Keys returns R2 object keys referenced by a user's flipbooks and media objects before erasure.
func (r *UserRepo) CollectOwnedR2Keys(ctx context.Context, userID string) ([]string, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		return nil, nil
	}
	rows, err := conn.Query(ctx, `
		SELECT DISTINCT key FROM (
			SELECT r2_pdf_key AS key FROM public.flipbooks WHERE user_id = $1 AND r2_pdf_key IS NOT NULL AND r2_pdf_key <> ''
			UNION ALL
			SELECT r2_cover_key AS key FROM public.flipbooks WHERE user_id = $1 AND r2_cover_key IS NOT NULL AND r2_cover_key <> ''
			UNION ALL
			SELECT m.r2_key AS key FROM public.media_objects m
			JOIN public.workspaces w ON w.id = m.workspace_id
			WHERE w.owner_user_id = $1 AND w.type = 'personal' AND m.r2_key IS NOT NULL AND m.r2_key <> ''
		) keys`, userID)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()
	var keys []string
	for rows.Next() {
		var k string
		if scanErr := rows.Scan(&k); scanErr == nil && k != "" {
			keys = append(keys, k)
		}
	}
	return keys, nil
}

// DeleteAccountCascade deletes a user's owned resources, memberships, personal workspaces, and profile inside a transaction.
func (r *UserRepo) DeleteAccountCascade(ctx context.Context, userID string) error {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		delete(r.users, userID)
		r.mu.Unlock()
		r.invalidate(userID)
		return nil
	}
	queries := []string{
		`UPDATE public.audit_logs SET actor_user_id = '[deleted]' WHERE actor_user_id = $1`,
		`DELETE FROM public.privacy_exports WHERE user_id = $1`,
		`DELETE FROM public.flipbooks WHERE user_id = $1`,
		`DELETE FROM public.media_objects WHERE workspace_id IN (SELECT id FROM public.workspaces WHERE owner_user_id = $1 AND type = 'personal')`,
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
	r.invalidate(userID)
	return nil
}
