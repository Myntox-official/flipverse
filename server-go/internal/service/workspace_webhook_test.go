package service

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
)

func TestWebhookService_IdempotencyAndStaleTimestamp(t *testing.T) {
	txm := postgres.NewTxManager(nil)
	ledger := repository.NewWebhookEventRepo(txm)
	users := repository.NewUserRepo(txm)
	svc := NewWebhookService(txm, ledger, users)

	t1 := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	tOlder := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)

	processed, err := svc.ProcessClerkEvent(context.Background(), clerk.WebhookEvent{
		SvixID:    "svix_1",
		Type:      "user.created",
		Timestamp: t1.UnixMilli(),
		Data: map[string]any{
			"id":              "user_1",
			"first_name":      "Fresh",
			"last_name":       "Name",
			"email_addresses": []any{map[string]any{"email_address": "fresh@example.com"}},
		},
	})
	if err != nil || !processed {
		t.Fatalf("expected first webhook to process, processed=%v err=%v", processed, err)
	}

	// Duplicate svix-id must be skipped idempotently
	dupProcessed, err := svc.ProcessClerkEvent(context.Background(), clerk.WebhookEvent{
		SvixID:    "svix_1",
		Type:      "user.updated",
		Timestamp: t1.UnixMilli(),
		Data:      map[string]any{"id": "user_1", "first_name": "Duplicate"},
	})
	if err != nil || dupProcessed {
		t.Fatalf("expected duplicate svix-id to be skipped, dupProcessed=%v err=%v", dupProcessed, err)
	}

	// Out-of-order older event with different svix-id must not overwrite newer user state
	_, err = svc.ProcessClerkEvent(context.Background(), clerk.WebhookEvent{
		SvixID:    "svix_2",
		Type:      "user.updated",
		Timestamp: tOlder.UnixMilli(),
		Data:      map[string]any{"id": "user_1", "first_name": "Stale"},
	})
	if err != nil {
		t.Fatalf("stale webhook err: %v", err)
	}
	u, err := users.GetByID(context.Background(), "user_1")
	if err != nil || u.Name != "Fresh Name" {
		t.Fatalf("expected Fresh Name preserved, got %+v", u)
	}
}

func TestWorkspaceService_MultiTenantIsolationConcurrencyAndTransfer(t *testing.T) {
	txm := postgres.NewTxManager(nil)
	wsRepo := repository.NewWorkspaceRepo(txm)
	auditRepo := repository.NewAuditRepo(txm)
	svc := NewWorkspaceService(txm, wsRepo, auditRepo)

	entA := domain.AuthIdentity{ClerkUserID: "ent_a", Email: "enta@example.com"}
	entB := domain.AuthIdentity{ClerkUserID: "ent_b", Email: "entb@example.com"}
	ed := domain.AuthIdentity{ClerkUserID: "usr_ed", Email: "editor@example.com", EmailVerified: true}

	wsA, _, err := svc.ProvisionBilling(context.Background(), entA, domain.PlanEnterprise, "Alpha Corp", 2, domain.SubActive, "")
	if err != nil {
		t.Fatalf("provision org A: %v", err)
	}
	_, _, err = svc.ProvisionBilling(context.Background(), entB, domain.PlanEnterprise, "Beta Corp", 2, domain.SubActive, "")
	if err != nil {
		t.Fatalf("provision org B: %v", err)
	}

	// Cross-tenant isolation returns NOT_FOUND
	if _, err := svc.ListMembers(context.Background(), wsA.ID, entB.ClerkUserID); !errors.Is(apperr.AsAppError(err), err) || apperr.AsAppError(err).Code != apperr.CodeNotFound {
		t.Fatalf("expected NOT_FOUND on cross-tenant access, got %v", err)
	}

	// Concurrent invites at seat limit=2 (1 admin + 1 slot): exactly 1 succeeds, 1 hits QUOTA_EXCEEDED
	var wg sync.WaitGroup
	var okCount, quotaCount int
	var mu sync.Mutex
	emails := []string{"editor@example.com", "second@example.com"}
	var acceptToken string

	for _, em := range emails {
		wg.Add(1)
		go func(email string) {
			defer wg.Done()
			_, urlPath, err := svc.CreateInvitation(context.Background(), wsA.ID, entA, email, domain.RoleEditor)
			mu.Lock()
			defer mu.Unlock()
			if err == nil {
				okCount++
				if email == "editor@example.com" {
					acceptToken = urlPath[len("/invite/accept?token="):]
				}
			} else if apperr.AsAppError(err).Code == apperr.CodeQuotaExceeded {
				quotaCount++
			}
		}(em)
	}
	wg.Wait()
	if okCount != 1 || quotaCount != 1 {
		t.Fatalf("expected 1 invite success and 1 QUOTA_EXCEEDED, got ok=%d quota=%d", okCount, quotaCount)
	}

	// If second@ won the race, revoke and invite editor@
	if acceptToken == "" {
		_, invs, _, _, _ := svc.ListInvitations(context.Background(), wsA.ID, entA.ClerkUserID)
		_, _ = svc.RevokeInvitation(context.Background(), wsA.ID, invs[0].ID, entA.ClerkUserID)
		_, urlPath, err := svc.CreateInvitation(context.Background(), wsA.ID, entA, "editor@example.com", domain.RoleEditor)
		if err != nil {
			t.Fatalf("create editor invite: %v", err)
		}
		acceptToken = urlPath[len("/invite/accept?token="):]
	}

	// Accept & Transfer Admin atomically
	if _, _, err := svc.AcceptInvitation(context.Background(), acceptToken, ed); err != nil {
		t.Fatalf("accept invite: %v", err)
	}
	if _, err := svc.TransferAdmin(context.Background(), wsA.ID, entA.ClerkUserID, ed.ClerkUserID, ""); err != nil {
		t.Fatalf("transfer admin: %v", err)
	}
	logs, err := svc.ListAuditLogs(context.Background(), wsA.ID, ed.ClerkUserID, 10, 0)
	if err != nil || len(logs) == 0 || logs[0].Action != "admin.transferred" {
		t.Fatalf("expected admin.transferred in audit log, got %+v err=%v", logs, err)
	}
}

func TestAuthService_GetAccessSnapshotAutoProvisionsProfileAndWorkspace(t *testing.T) {
	txm := postgres.NewTxManager(nil)
	users := repository.NewUserRepo(txm)
	wsRepo := repository.NewWorkspaceRepo(txm)
	authSvc := NewAuthService(config.Config{}, txm, users, wsRepo, nil)

	id := domain.AuthIdentity{
		ClerkUserID: "user_new_sync_1",
		Email:       "sync@example.com",
		Name:        "Sync Tester",
	}
	snap, err := authSvc.GetAccessSnapshot(context.Background(), id)
	if err != nil {
		t.Fatalf("GetAccessSnapshot: %v", err)
	}
	if snap.User["id"] != id.ClerkUserID || snap.User["email"] != id.Email {
		t.Fatalf("unexpected snapshot user: %+v", snap.User)
	}

	persisted, err := users.GetByID(context.Background(), id.ClerkUserID)
	if err != nil || persisted.Email != id.Email || persisted.Name != id.Name {
		t.Fatalf("expected user profile persisted on first auth call, got %+v err=%v", persisted, err)
	}
	list, err := wsRepo.ListForUser(context.Background(), id.ClerkUserID)
	if err != nil || len(list) != 1 || list[0].Workspace.Type != domain.WorkspacePersonal {
		t.Fatalf("expected personal workspace persisted, got %+v err=%v", list, err)
	}
}

func TestEffectivePermissionsForPlanAndRole(t *testing.T) {
	has := func(perms []string, target string) bool {
		for _, p := range perms {
			if p == target {
				return true
			}
		}
		return false
	}

	viewer := effectivePermissionsForPlanAndRole(domain.PlanFree, domain.RoleViewer)
	if !has(viewer, "ebook:view") || has(viewer, "ebook:share") || has(viewer, "ebook:edit") {
		t.Fatalf("unexpected viewer perms: %v", viewer)
	}

	standard := effectivePermissionsForPlanAndRole(domain.PlanStandard, domain.RoleEditor)
	if !has(standard, "ebook:share") || !has(standard, "ebook:delete") || has(standard, "org:create") {
		t.Fatalf("unexpected standard perms: %v", standard)
	}

	entAdmin := effectivePermissionsForPlanAndRole(domain.PlanEnterprise, domain.RoleAdmin)
	if !has(entAdmin, "ebook:share") || !has(entAdmin, "org:create") || !has(entAdmin, "org:manage_members") {
		t.Fatalf("unexpected enterprise admin perms: %v", entAdmin)
	}

	// Standard + Viewer and Enterprise + Viewer must both resolve strictly to ["ebook:view"]
	for _, p := range []domain.Plan{domain.PlanFree, domain.PlanStandard, domain.PlanEnterprise} {
		vp := effectivePermissionsForPlanAndRole(p, domain.RoleViewer)
		if len(vp) != 1 || vp[0] != "ebook:view" {
			t.Fatalf("expected strictly [ebook:view] for %s+viewer, got %v", p, vp)
		}
	}

	// Free non-viewer has authoring + delete, no share/org
	freeEditor := effectivePermissionsForPlanAndRole(domain.PlanFree, domain.RoleEditor)
	if !has(freeEditor, "ebook:generate") || !has(freeEditor, "ebook:delete") || has(freeEditor, "ebook:share") || has(freeEditor, "org:create") {
		t.Fatalf("unexpected free editor perms: %v", freeEditor)
	}
}

func TestWebhookService_StaleOrderOwnershipAndSoftDelete(t *testing.T) {
	txm := postgres.NewTxManager(nil)
	ledger := repository.NewWebhookEventRepo(txm)
	users := repository.NewUserRepo(txm)
	wsRepo := repository.NewWorkspaceRepo(txm)
	svc := NewWebhookService(txm, ledger, users).WithWorkspaces(wsRepo)

	tNow := time.Now().UTC()
	// 1. Newer user.updated arrives first
	ok, err := svc.ProcessClerkEvent(context.Background(), clerk.WebhookEvent{
		SvixID:    "svix_newer",
		Type:      "user.updated",
		Timestamp: tNow.UnixMilli(),
		Data: map[string]any{
			"id":         "user_sync_test",
			"first_name": "Newer",
			"last_name":  "Name",
			"email_addresses": []any{
				map[string]any{"email_address": "Newer@Example.com"},
			},
		},
	})
	if err != nil || !ok {
		t.Fatalf("expected newer event processed, got ok=%v err=%v", ok, err)
	}

	// 2. Older out-of-order user.created arrives later -> ignored_stale, does not regress name/email
	_, err = svc.ProcessClerkEvent(context.Background(), clerk.WebhookEvent{
		SvixID:    "svix_older",
		Type:      "user.created",
		Timestamp: tNow.Add(-10 * time.Minute).UnixMilli(),
		Data: map[string]any{
			"id":         "user_sync_test",
			"first_name": "Stale",
			"last_name":  "Old",
			"email_addresses": []any{
				map[string]any{"email_address": "stale@example.com"},
			},
		},
	})
	if err != nil {
		t.Fatalf("unexpected error on stale event: %v", err)
	}
	u, err := users.GetByID(context.Background(), "user_sync_test")
	if err != nil {
		t.Fatalf("GetByID: %v", err)
	}
	if u.Name != "Newer Name" || u.Email != "newer@example.com" {
		t.Fatalf("stale event overwrote newer state or failed lowercase normalization: %+v", u)
	}
	if u.Plan != domain.PlanFree || u.Role != domain.RoleViewer {
		t.Fatalf("unexpected default entitlements: %+v", u)
	}

	// 3. user.deleted revokes access (GetAccessSnapshot returns ACCOUNT_SUSPENDED)
	_, err = svc.ProcessClerkEvent(context.Background(), clerk.WebhookEvent{
		SvixID:    "svix_del",
		Type:      "user.deleted",
		Timestamp: tNow.Add(time.Minute).UnixMilli(),
		Data:      map[string]any{"id": "user_sync_test"},
	})
	if err != nil {
		t.Fatalf("user.deleted: %v", err)
	}
	authSvc := NewAuthService(config.Config{}, txm, users, wsRepo, nil)
	_, snapErr := authSvc.GetAccessSnapshot(context.Background(), domain.AuthIdentity{ClerkUserID: "user_sync_test"})
	if snapErr == nil {
		t.Fatalf("expected ACCOUNT_SUSPENDED error after user.deleted")
	}
}

func TestAuthService_ConcurrentJITSingleflight(t *testing.T) {
	txm := postgres.NewTxManager(nil)
	users := repository.NewUserRepo(txm)
	wsRepo := repository.NewWorkspaceRepo(txm)
	authSvc := NewAuthService(config.Config{}, txm, users, wsRepo, nil)

	const workers = 12
	errs := make(chan error, workers)
	for i := 0; i < workers; i++ {
		go func() {
			_, err := authSvc.GetAccessSnapshot(context.Background(), domain.AuthIdentity{
				ClerkUserID: "user_jit_concurrent",
				Email:       "jit@example.com",
				Name:        "JIT User",
			})
			errs <- err
		}()
	}
	for i := 0; i < workers; i++ {
		if err := <-errs; err != nil {
			t.Fatalf("concurrent JIT failed: %v", err)
		}
	}
}

func TestAuthService_CacheAndImmediateSuspensionInvalidation(t *testing.T) {
	txm := postgres.NewTxManager(nil)
	users := repository.NewUserRepo(txm)
	wsRepo := repository.NewWorkspaceRepo(txm)
	ledger := repository.NewWebhookEventRepo(txm)
	authSvc := NewAuthService(config.Config{}, txm, users, wsRepo, nil)
	webhookSvc := NewWebhookService(txm, ledger, users).WithWorkspaces(wsRepo).WithAuthInvalidator(authSvc)

	ctx := context.Background()
	t1 := time.Date(2026, 12, 3, 12, 0, 0, 0, time.UTC)
	_, err := webhookSvc.ProcessClerkEvent(ctx, clerk.WebhookEvent{
		SvixID:    "svix_cache_1",
		Type:      "user.created",
		Timestamp: t1.UnixMilli(),
		Data: map[string]any{
			"id":              "user_cache_test",
			"first_name":      "Initial",
			"last_name":       "Name",
			"email_addresses": []any{map[string]any{"email_address": "cache@example.com"}},
		},
	})
	if err != nil {
		t.Fatalf("webhook create user: %v", err)
	}

	id := domain.AuthIdentity{ClerkUserID: "user_cache_test", Email: "cache@example.com", Name: "Initial Name"}
	snap1, err := authSvc.GetAccessSnapshot(ctx, id)
	if err != nil || snap1.User["name"] != "Initial Name" {
		t.Fatalf("expected Initial Name, got %+v err=%v", snap1, err)
	}
	// Cache hit succeeds cleanly
	snap2, err := authSvc.GetAccessSnapshot(ctx, id)
	if err != nil || snap2.User["name"] != "Initial Name" {
		t.Fatalf("expected cached Initial Name, got %+v err=%v", snap2, err)
	}

	// Webhook update immediately invalidates cache
	_, err = webhookSvc.ProcessClerkEvent(ctx, clerk.WebhookEvent{
		SvixID:    "svix_cache_2",
		Type:      "user.updated",
		Timestamp: t1.Add(time.Minute).UnixMilli(),
		Data: map[string]any{
			"id":              "user_cache_test",
			"first_name":      "Updated",
			"last_name":       "User",
			"email_addresses": []any{map[string]any{"email_address": "cache@example.com"}},
		},
	})
	if err != nil {
		t.Fatalf("webhook update user: %v", err)
	}
	snap3, err := authSvc.GetAccessSnapshot(ctx, id)
	if err != nil || snap3.User["name"] != "Updated User" {
		t.Fatalf("expected cache invalidated to Updated User, got %+v err=%v", snap3, err)
	}

	// SuspendUser immediately evicts cache and enforces 403 ACCOUNT_SUSPENDED
	if err := users.SuspendUser(ctx, "user_cache_test"); err != nil {
		t.Fatalf("SuspendUser: %v", err)
	}
	_, suspErr := authSvc.GetAccessSnapshot(ctx, id)
	appErr := apperr.AsAppError(suspErr)
	if appErr == nil || appErr.Code != apperr.CodeAccountSuspended {
		t.Fatalf("expected ACCOUNT_SUSPENDED immediately after suspension, got %v", suspErr)
	}
}
