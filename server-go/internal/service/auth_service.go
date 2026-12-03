package service

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/util"
	"golang.org/x/sync/singleflight"
)

// TxRunner runs callbacks inside an atomic database transaction.
type TxRunner interface {
	WithTx(ctx context.Context, fn func(ctx context.Context) error) error
}

// AuthService orchestrates user access hydration, account deletion, and Clerk OAuth tokens.
type AuthService struct {
	cfg          config.Config
	txm          TxRunner
	users        *repository.UserRepo
	workspaces   *repository.WorkspaceRepo
	clerk        *clerk.Client
	r2           *r2.Client
	shareCountFn func(userID string) int
	jitGroup     singleflight.Group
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

// NewAuthService constructs an AuthService.
func NewAuthService(
	cfg config.Config,
	txm TxRunner,
	users *repository.UserRepo,
	workspaces *repository.WorkspaceRepo,
	clerkClient *clerk.Client,
) *AuthService {
	return &AuthService{
		cfg:        cfg,
		txm:        txm,
		users:      users,
		workspaces: workspaces,
		clerk:      clerkClient,
	}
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

// GetAccessSnapshot hydrates the authenticated user's profile, workspaces, and effective permissions,
// auto-provisioning and syncing public.profiles + personal workspace into Neon PostgreSQL on first sign-in.
func (s *AuthService) GetAccessSnapshot(ctx context.Context, id domain.AuthIdentity, orgIDs ...string) (AccessSnapshot, error) {
	u, err := s.users.GetByID(ctx, id.ClerkUserID)
	if err != nil || u.Email == "" || u.Name == "" {
		res, sfErr, _ := s.jitGroup.Do(id.ClerkUserID, func() (any, error) {
			started := time.Now()
			email, name := id.Email, id.Name
			if (email == "" || name == "") && s.clerk != nil && s.cfg.ClerkSecretKey != "" {
				apiCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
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
			if _, upsertErr := s.users.UpsertClerkIdentity(ctx, id.ClerkUserID, email, name, "", id.EmailVerified, time.Now().UTC()); upsertErr != nil {
				slog.Warn("clerk_jit_sync",
					slog.String("clerk_user_id", id.ClerkUserID),
					slog.String("sync_source", "jit"),
					slog.String("outcome", "failed"),
					slog.Int64("duration_ms", time.Since(started).Milliseconds()),
				)
				return domain.User{}, upsertErr
			}
			synced, getErr := s.users.GetByID(ctx, id.ClerkUserID)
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
	if u.IsSuspended {
		return AccessSnapshot{}, apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}

	ws, _, err := s.workspaces.EnsurePersonal(ctx, id.ClerkUserID, u.Email, u.Name)
	if err != nil {
		return AccessSnapshot{}, err
	}
	summaries, err := s.workspaces.ListForUser(ctx, id.ClerkUserID)
	if err != nil {
		return AccessSnapshot{}, err
	}

	requestedOrgID := ""
	if len(orgIDs) > 0 {
		requestedOrgID = orgIDs[0]
	}

	var activeOrg any
	effectiveRole := u.Role
	orgs := make([]any, 0)
	for _, sum := range summaries {
		if sum.Workspace.Type == domain.WorkspaceEnterprise {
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

	sharesUsedToday := 0
	if s.shareCountFn != nil {
		sharesUsedToday = s.shareCountFn(u.ID)
	}
	var sharesRemainingToday any = dailyLimit
	if limitInt, ok := dailyLimit.(int); ok {
		sharesRemainingToday = max(0, limitInt-sharesUsedToday)
	}

	ebooksUsed, storageUsedBytes, _ := s.users.GetUsageStats(ctx, u.ID)
	var ebooksRemaining any
	if maxLifetimeEbooks != nil {
		ebooksRemaining = max(0, 3-ebooksUsed)
	}

	nowUTC := time.Now().UTC()
	resetsAtUTC := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day()+1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339)

	return AccessSnapshot{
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
	}, nil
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
