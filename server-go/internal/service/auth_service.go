package service

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/util"
	"golang.org/x/sync/errgroup"
	"golang.org/x/sync/singleflight"
)

const (
	authAccessCacheTTL        = 3 * time.Minute
	authAccessCacheMaxEntries = 2048
)

// TxRunner runs callbacks inside an atomic database transaction.
type TxRunner interface {
	WithTx(ctx context.Context, fn func(ctx context.Context) error) error
}

type txStateChecker interface {
	InTx(ctx context.Context) bool
}

type accessCacheEntry struct {
	snap      AccessSnapshot
	expiresAt time.Time
}

// AuthService orchestrates user access hydration, account deletion, and Clerk OAuth tokens.
type AuthService struct {
	cfg             config.Config
	txm             TxRunner
	users           *repository.UserRepo
	workspaces      *repository.WorkspaceRepo
	clerk           *clerk.Client
	r2              *r2.Client
	shareCountFn    func(userID string) int
	shareCountCtxFn func(ctx context.Context, userID string) int
	jitGroup        singleflight.Group
	snapGroup       singleflight.Group
	cacheMu         sync.RWMutex
	snapCache       map[string]accessCacheEntry
	cacheGen        atomic.Uint64
}

// WithR2 attaches an R2 client for object cleanup during account erasure.
func (s *AuthService) WithR2(client *r2.Client) *AuthService {
	s.r2 = client
	return s
}

// WithShareCountFn attaches a live share-usage counter for /api/auth/me/access quota reporting.
func (s *AuthService) WithShareCountFn(fn func(userID string) int) *AuthService {
	s.shareCountFn = fn
	return s
}

// WithShareCountContextFn attaches a request-context-aware live share-usage counter.
func (s *AuthService) WithShareCountContextFn(fn func(ctx context.Context, userID string) int) *AuthService {
	s.shareCountCtxFn = fn
	return s
}

// NewAuthService constructs an AuthService.
func NewAuthService(
	cfg config.Config,
	txm TxRunner,
	users *repository.UserRepo,
	workspaces *repository.WorkspaceRepo,
	clerkClient *clerk.Client,
) *AuthService {
	svc := &AuthService{
		cfg:        cfg,
		txm:        txm,
		users:      users,
		workspaces: workspaces,
		clerk:      clerkClient,
		snapCache:  make(map[string]accessCacheEntry),
	}
	if users != nil {
		users.SetInvalidator(svc.InvalidateUser)
	}
	return svc
}

// InvalidateUser immediately evicts cached entitlements/snapshots for userID across all scopes.
func (s *AuthService) InvalidateUser(userID string) {
	if s == nil || userID == "" {
		return
	}
	s.cacheGen.Add(1)
	s.jitGroup.Forget(userID)
	prefix := userID + "\x00"
	s.cacheMu.Lock()
	for k := range s.snapCache {
		if strings.HasPrefix(k, prefix) {
			delete(s.snapCache, k)
			s.snapGroup.Forget(k)
		}
	}
	s.cacheMu.Unlock()
}

// InvalidateAll clears all cached access snapshots (e.g., on organization-wide membership or billing updates).
func (s *AuthService) InvalidateAll() {
	if s == nil {
		return
	}
	s.cacheGen.Add(1)
	s.cacheMu.Lock()
	for k := range s.snapCache {
		delete(s.snapCache, k)
		s.snapGroup.Forget(k)
	}
	s.cacheMu.Unlock()
}

func (s *AuthService) getCachedSnapshot(key string, now time.Time) (AccessSnapshot, bool) {
	s.cacheMu.RLock()
	entry, ok := s.snapCache[key]
	s.cacheMu.RUnlock()
	if !ok || now.After(entry.expiresAt) {
		return AccessSnapshot{}, false
	}
	return entry.snap, true
}

func (s *AuthService) setCachedSnapshot(key string, snap AccessSnapshot, now time.Time, expectedGen uint64) {
	if s.cacheGen.Load() != expectedGen {
		return
	}
	s.cacheMu.Lock()
	defer s.cacheMu.Unlock()
	if s.cacheGen.Load() != expectedGen {
		return
	}
	if s.snapCache == nil {
		s.snapCache = make(map[string]accessCacheEntry)
	}
	if len(s.snapCache) >= authAccessCacheMaxEntries {
		for k, v := range s.snapCache {
			if now.After(v.expiresAt) {
				delete(s.snapCache, k)
			}
		}
		if len(s.snapCache) >= authAccessCacheMaxEntries {
			s.snapCache = make(map[string]accessCacheEntry)
		}
	}
	s.snapCache[key] = accessCacheEntry{snap: snap, expiresAt: now.Add(authAccessCacheTTL)}
}

// AccessSnapshot matches the /api/auth/me/access frontend contract.
type AccessSnapshot struct {
	User            map[string]any `json:"user"`
	PlanConfig      map[string]any `json:"planConfig"`
	Organization    any            `json:"organization"`
	Organizations   []any          `json:"organizations"`
	SharesUsedToday int            `json:"sharesUsedToday"`
	ShareQuota      map[string]any `json:"shareQuota"`
	Permissions     []string       `json:"permissions"`
	Quotas          map[string]any `json:"quotas"`
}

// AuthorizeScope verifies account status, optional org membership, and edit role using the cached access snapshot.
func (s *AuthService) AuthorizeScope(ctx context.Context, id domain.AuthIdentity, orgID string, requireEdit bool) error {
	orgID = strings.TrimSpace(orgID)
	if orgID != "" && !util.IsUUID(orgID) {
		return apperr.BadRequest("Invalid organization ID.")
	}
	snap, err := s.GetAccessSnapshot(ctx, id, orgID)
	if err != nil {
		return err
	}
	if suspended, _ := snap.User["isSuspended"].(bool); suspended {
		return apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}
	if orgID != "" && snap.Organization == nil {
		return apperr.Forbidden(apperr.CodeForbiddenWorkspace, "You are not a member of this organization.")
	}
	roleStr, _ := snap.User["role"].(string)
	if requireEdit && domain.Role(roleStr) == domain.RoleViewer {
		if orgID != "" {
			return apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access in this organization.")
		}
		return apperr.Forbidden(apperr.CodeForbidden, "Viewers have read-only access.")
	}
	return nil
}

// GetAccessSnapshot hydrates the authenticated user's profile, workspaces, and effective permissions,
// auto-provisioning and syncing public.profiles + personal workspace into Neon PostgreSQL on first sign-in.
func (s *AuthService) GetAccessSnapshot(ctx context.Context, id domain.AuthIdentity, orgIDs ...string) (AccessSnapshot, error) {
	t0 := time.Now()
	requestedOrgID := ""
	if len(orgIDs) > 0 {
		requestedOrgID = strings.TrimSpace(orgIDs[0])
	}
	cacheKey := id.ClerkUserID + "\x00" + requestedOrgID
	inTx := false
	if tc, ok := s.txm.(txStateChecker); ok && tc.InTx(ctx) {
		inTx = true
	}
	if !inTx {
		if cached, ok := s.getCachedSnapshot(cacheKey, t0); ok {
			logger.RecordStage(ctx, "auth_cache", time.Since(t0))
			return cached, nil
		}
	}

	loadSnapshot := func(workCtx context.Context) (AccessSnapshot, error) {
		genBefore := s.cacheGen.Load()
		uStart := time.Now()
		u, err := s.users.GetByID(workCtx, id.ClerkUserID)
		if err != nil || u.Email == "" || u.Name == "" {
			res, sfErr, _ := s.jitGroup.Do(id.ClerkUserID, func() (any, error) {
				started := time.Now()
				email, name := id.Email, id.Name
				if (email == "" || name == "") && s.clerk != nil && s.cfg.ClerkSecretKey != "" {
					apiCtx, cancel := context.WithTimeout(workCtx, 5*time.Second)
					cEmail, cName, fetchErr := s.clerk.FetchUserProfile(apiCtx, id.ClerkUserID)
					cancel()
					if fetchErr == nil {
						if email == "" {
							email = cEmail
						}
						if name == "" {
							name = cName
						}
					}
				}
				if _, upsertErr := s.users.UpsertClerkIdentity(workCtx, id.ClerkUserID, email, name, "", id.EmailVerified, time.Now().UTC()); upsertErr != nil {
					slog.Warn("clerk_jit_sync",
						slog.String("clerk_user_id", id.ClerkUserID),
						slog.String("sync_source", "jit"),
						slog.String("outcome", "failed"),
						slog.Int64("duration_ms", time.Since(started).Milliseconds()),
					)
					return domain.User{}, upsertErr
				}
				synced, getErr := s.users.GetByID(workCtx, id.ClerkUserID)
				if getErr == nil {
					slog.Info("clerk_jit_sync",
						slog.String("clerk_user_id", id.ClerkUserID),
						slog.String("sync_source", "jit"),
						slog.String("outcome", "synced"),
						slog.Int64("duration_ms", time.Since(started).Milliseconds()),
					)
				}
				return synced, getErr
			})
			if sfErr != nil {
				return AccessSnapshot{}, sfErr
			}
			if synced, ok := res.(domain.User); ok && synced.ID != "" {
				u = synced
			}
		}
		logger.RecordStage(ctx, "auth_user", time.Since(uStart))
		if u.IsSuspended {
			return AccessSnapshot{}, apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
		}

		fanStart := time.Now()
		var summaries []repository.WorkspaceSummary
		var ebooksUsed int
		var storageUsedBytes int64
		var sharesUsedToday int

		fetchWorkspaces := func(c context.Context) error {
			var listErr error
			summaries, listErr = s.workspaces.ListForUser(c, id.ClerkUserID)
			return listErr
		}
		fetchUsage := func(c context.Context) error {
			ebooksUsed, storageUsedBytes, _ = s.users.GetUsageStats(c, u.ID)
			return nil
		}
		fetchShares := func(c context.Context) error {
			if s.shareCountCtxFn != nil {
				sharesUsedToday = s.shareCountCtxFn(c, u.ID)
			} else if s.shareCountFn != nil {
				sharesUsedToday = s.shareCountFn(u.ID)
			}
			return nil
		}

		if inTx {
			if err := fetchWorkspaces(workCtx); err != nil {
				return AccessSnapshot{}, err
			}
			_ = fetchUsage(workCtx)
			_ = fetchShares(workCtx)
		} else {
			g, gCtx := errgroup.WithContext(workCtx)
			g.Go(func() error { return fetchWorkspaces(gCtx) })
			g.Go(func() error { return fetchUsage(gCtx) })
			g.Go(func() error { return fetchShares(gCtx) })
			if err := g.Wait(); err != nil {
				return AccessSnapshot{}, err
			}
		}
		logger.RecordStage(ctx, "auth_fanout", time.Since(fanStart))

		var ws domain.Workspace
		foundPersonal := false
		var activeOrg any
		effectiveRole := u.Role
		orgs := make([]any, 0)
		for _, sum := range summaries {
			if sum.Workspace.Type == domain.WorkspacePersonal {
				ws = sum.Workspace
				foundPersonal = true
			} else if sum.Workspace.Type == domain.WorkspaceEnterprise {
				orgs = append(orgs, map[string]any{
					"id":            sum.Workspace.ID,
					"name":          sum.Workspace.Name,
					"slug":          sum.Workspace.Slug,
					"role":          sum.Role,
					"status":        "active",
					"billingStatus": sum.Workspace.SubscriptionStatus,
				})
				if requestedOrgID != "" && sum.Workspace.ID == requestedOrgID {
					billingStatus := "active"
					if sum.Workspace.IsFrozen() {
						billingStatus = "frozen"
					}
					activeOrg = map[string]any{
						"orgId":         sum.Workspace.ID,
						"orgName":       sum.Workspace.Name,
						"orgSlug":       sum.Workspace.Slug,
						"role":          sum.Role,
						"status":        "active",
						"billingStatus": billingStatus,
						"adminUserId":   sum.Workspace.OwnerUserID,
					}
					effectiveRole = sum.Role
				}
			}
		}

		if !foundPersonal {
			var epErr error
			ws, _, epErr = s.workspaces.EnsurePersonal(workCtx, id.ClerkUserID, u.Email, u.Name)
			if epErr != nil {
				return AccessSnapshot{}, epErr
			}
		}

		plan := ws.Plan
		if u.Plan != "" && u.Plan != domain.PlanFree {
			plan = u.Plan
		}

		perms := effectivePermissionsForPlanAndRole(plan, effectiveRole)

		var dailyLimit any = 0
		var maxLifetimeEbooks any = 3
		var storageLimitBytes int64 = 1 << 30 // 1 GB
		if plan == domain.PlanStandard {
			dailyLimit = domain.StandardDailyShareLimit
			maxLifetimeEbooks = nil
			storageLimitBytes = 25 << 30
		} else if plan == domain.PlanEnterprise {
			dailyLimit = nil
			maxLifetimeEbooks = nil
			storageLimitBytes = 250 << 30
		}

		var sharesRemainingToday any = dailyLimit
		if limitInt, ok := dailyLimit.(int); ok {
			sharesRemainingToday = max(0, limitInt-sharesUsedToday)
		}

		var ebooksRemaining any
		if maxLifetimeEbooks != nil {
			ebooksRemaining = max(0, 3-ebooksUsed)
		}

		nowUTC := time.Now().UTC()
		resetsAtUTC := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day()+1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339)

		snap := AccessSnapshot{
			User: map[string]any{
				"id":                   u.ID,
				"name":                 u.Name,
				"email":                u.Email,
				"plan":                 plan,
				"role":                 effectiveRole,
				"status":               "active",
				"isSuspended":          u.IsSuspended,
				"ebooksGeneratedCount": ebooksUsed,
				"storageUsedBytes":     storageUsedBytes,
				"billingStatus":        u.BillingStatus,
			},
			PlanConfig: map[string]any{
				"slug":            plan,
				"canShareLinks":   plan != domain.PlanFree,
				"dailyShareLimit": dailyLimit,
			},
			Organization:    activeOrg,
			Organizations:   orgs,
			SharesUsedToday: sharesUsedToday,
			ShareQuota: map[string]any{
				"usedToday":   sharesUsedToday,
				"dailyLimit":  dailyLimit,
				"resetsAtUtc": resetsAtUTC,
			},
			Permissions: perms,
			Quotas: map[string]any{
				"maxLifetimeEbooks":    maxLifetimeEbooks,
				"ebooksUsed":           ebooksUsed,
				"ebooksRemaining":      ebooksRemaining,
				"dailyShareLimit":      dailyLimit,
				"sharesUsedToday":      sharesUsedToday,
				"sharesRemainingToday": sharesRemainingToday,
				"resetsAtUtc":          resetsAtUTC,
				"allowOrgs":            plan == domain.PlanEnterprise,
				"storageUsedBytes":     storageUsedBytes,
				"storageLimitBytes":    storageLimitBytes,
			},
		}
		if !inTx {
			s.setCachedSnapshot(cacheKey, snap, time.Now(), genBefore)
		}
		return snap, nil
	}

	if inTx {
		return loadSnapshot(ctx)
	}
	res, err, _ := s.snapGroup.Do(cacheKey, func() (any, error) {
		sfCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		return loadSnapshot(sfCtx)
	})
	if err != nil {
		return AccessSnapshot{}, err
	}
	return res.(AccessSnapshot), nil
}

// GetProviderOAuthToken retrieves a server-side OAuth access token via Clerk SDK v2.
func (s *AuthService) GetProviderOAuthToken(ctx context.Context, clerkUserID, provider string, requiredScopes ...string) (clerk.OAuthTokenInfo, error) {
	if s.clerk == nil {
		return clerk.OAuthTokenInfo{}, apperr.New(http.StatusServiceUnavailable, apperr.CodeServiceUnavailable, "Clerk client is not configured.")
	}
	return s.clerk.FetchOAuthAccessToken(ctx, clerkUserID, provider, requiredScopes...)
}

// DeleteAccount removes all user-owned Neon records inside a transaction, purges R2 objects, and optionally deletes the Clerk user.
func (s *AuthService) DeleteAccount(ctx context.Context, clerkUserID string) error {
	var r2Keys []string
	if err := s.txm.WithTx(ctx, func(txCtx context.Context) error {
		keys, err := s.users.CollectOwnedR2Keys(txCtx, clerkUserID)
		if err != nil {
			return err
		}
		r2Keys = keys
		return s.users.DeleteAccountCascade(txCtx, clerkUserID)
	}); err != nil {
		return err
	}
	s.InvalidateUser(clerkUserID)

	if s.r2 != nil && s.r2.IsConfigured() && len(r2Keys) > 0 {
		_ = s.r2.DeleteObjects(ctx, r2Keys)
	}

	if s.cfg.ClerkSecretKey != "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodDelete, "https://api.clerk.com/v1/users/"+clerkUserID, nil)
		if err == nil {
			req.Header.Set("Authorization", "Bearer "+s.cfg.ClerkSecretKey)
			client := util.SharedHTTPClient(s.cfg.HTTPReadHeaderTimeout)
			if resp, doErr := client.Do(req); doErr == nil {
				util.DrainAndClose(resp.Body)
			}
		}
	}
	return nil
}

// effectivePermissionsForPlanAndRole returns the canonical frontend capability keys
// for the user's effective plan and role.
func effectivePermissionsForPlanAndRole(plan domain.Plan, role domain.Role) []string {
	if role == domain.RoleViewer {
		return []string{"ebook:view"}
	}
	switch plan {
	case domain.PlanEnterprise:
		if role == domain.RoleAdmin {
			return []string{
				"ebook:view",
				"ebook:generate",
				"ebook:edit",
				"ebook:delete",
				"ebook:share",
				"org:create",
				"org:manage_members",
			}
		}
		return []string{"ebook:view", "ebook:generate", "ebook:edit", "ebook:delete", "ebook:share"}
	case domain.PlanStandard:
		return []string{"ebook:view", "ebook:generate", "ebook:edit", "ebook:delete", "ebook:share"}
	default:
		return []string{"ebook:view", "ebook:generate", "ebook:edit", "ebook:delete"}
	}
}
