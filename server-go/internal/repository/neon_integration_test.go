package repository_test

import (
	"context"
	"os"
	"testing"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/util"
)

func TestIsUUID(t *testing.T) {
	if !util.IsUUID(util.NewUUIDv4()) {
		t.Fatal("expected generated UUIDv4 to validate")
	}
	for _, invalid := range []string{"", "my-slug", "123", "zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz", "550e8400e29b41d4a716446655440000"} {
		if util.IsUUID(invalid) {
			t.Fatalf("expected invalid UUID %q to return false", invalid)
		}
	}
}

// TestNeonEndToEnd exercises live Neon Postgres queries fixed in migrations 001-005 and repositories.
// Run explicitly with: RUN_NEON_INTEGRATION=1 go test -v ./internal/repository -run TestNeonEndToEnd
func TestNeonEndToEnd(t *testing.T) {
	if os.Getenv("RUN_NEON_INTEGRATION") != "1" {
		t.Skip("skipping live Neon integration test (set RUN_NEON_INTEGRATION=1 to run)")
	}
	config.LoadDotEnv("../../../.env.local", "../../../.env", "../../.env")
	cfg, err := config.Load()
	if err != nil {
		t.Fatalf("config.Load: %v", err)
	}
	if cfg.DatabaseURL == "" {
		t.Fatal("DATABASE_URL is empty")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pool, err := postgres.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		t.Fatalf("postgres.NewPool: %v", err)
	}
	defer pool.Close()

	txm := postgres.NewTxManager(pool)
	users := repository.NewUserRepo(txm)
	wsRepo := repository.NewWorkspaceRepo(txm)
	fbRepo := repository.NewFlipbookRepo(txm)
	exports := repository.NewPrivacyExportRepo(txm)

	userID := "usr_test_" + util.RandomHex(6)
	t.Cleanup(func() {
		cleanCtx, cleanCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanCancel()
		_ = txm.WithTx(cleanCtx, func(c context.Context) error {
			return users.DeleteAccountCascade(c, userID)
		})
	})

	if err := users.UpsertFromWebhook(ctx, userID, "neon-test@example.com", "Neon Tester", time.Now().UTC()); err != nil {
		t.Fatalf("UpsertFromWebhook: %v", err)
	}
	profile, err := users.GetByID(ctx, userID)
	if err != nil {
		t.Fatalf("users.GetByID: %v", err)
	}
	if profile.Email != "neon-test@example.com" {
		t.Fatalf("unexpected email: %q", profile.Email)
	}

	ws, _, err := wsRepo.EnsurePersonal(ctx, userID, profile.Email, profile.Name)
	if err != nil {
		t.Fatalf("EnsurePersonal: %v", err)
	}

	// Create flipbook without WorkspaceID to prove upsertPg resolves personal workspace + preserves created_by.
	slug := "neon-smoke-" + util.RandomHex(4)
	created, err := fbRepo.Create(ctx, domain.Flipbook{
		UserID:     userID,
		Title:      "Neon Integration Book",
		Slug:       slug,
		Visibility: "private",
	})
	if err != nil {
		t.Fatalf("fbRepo.Create: %v", err)
	}
	if _, err := fbRepo.GetByIDOrSlug(ctx, created.ID); err != nil {
		t.Fatalf("GetByIDOrSlug by UUID: %v", err)
	}
	bySlug, err := fbRepo.GetByIDOrSlug(ctx, slug)
	if err != nil {
		t.Fatalf("GetByIDOrSlug by slug: %v", err)
	}
	if bySlug.WorkspaceID != ws.ID {
		t.Fatalf("expected auto-resolved personal workspace %s, got %q", ws.ID, bySlug.WorkspaceID)
	}

	// Optimistic locking conflict check returns CONFLICT_STALE_VERSION; valid expectedVersion bumps 1 -> 2.
	_, err = fbRepo.UpdateVersioned(ctx, created.ID, userID, 99, func(fb *domain.Flipbook) {
		fb.Title = "Should Fail"
	})
	if err == nil {
		t.Fatal("expected stale version error, got nil")
	}
	if appErr := apperr.AsAppError(err); appErr.Code != apperr.CodeStaleVersion {
		t.Fatalf("expected CONFLICT_STALE_VERSION, got %v", err)
	}
	updated, err := fbRepo.UpdateVersioned(ctx, created.ID, userID, 1, func(fb *domain.Flipbook) {
		fb.Title = "Updated Title"
	})
	if err != nil || updated.Version != 2 {
		t.Fatalf("expected version 2 update to succeed, got version=%d err=%v", updated.Version, err)
	}

	// Privacy export metadata vs payload check.
	exp, err := exports.Create(ctx, userID, &ws.ID)
	if err != nil {
		t.Fatalf("exports.Create: %v", err)
	}
	if err := exports.MarkCompleted(ctx, exp.ID, userID, "", util.SHA256Hex("ok"), []byte(`{"ok":true}`), time.Now().UTC().Add(time.Hour)); err != nil {
		t.Fatalf("exports.MarkCompleted: %v", err)
	}
	meta, err := exports.GetOwnedMeta(ctx, exp.ID, userID)
	if err != nil || len(meta.Payload) != 0 || meta.Status != "completed" {
		t.Fatalf("unexpected GetOwnedMeta result: err=%v payloadLen=%d status=%s", err, len(meta.Payload), meta.Status)
	}
	full, err := exports.GetOwned(ctx, exp.ID, userID)
	if err != nil || len(full.Payload) == 0 {
		t.Fatalf("unexpected GetOwned result: err=%v payloadLen=%d", err, len(full.Payload))
	}

	shares := repository.NewSharingRepo(txm, fbRepo, nil)
	// Upgrade test user to standard & publish book to unlisted so CreateShareLink runs full INSERT INTO share_links.
	if err := txm.WithTx(ctx, func(c context.Context) error {
		_, e := txm.Conn(c).Exec(c, `UPDATE public.profiles SET plan_tier = 'standard', role = 'editor' WHERE id = $1`, userID)
		return e
	}); err != nil {
		t.Fatalf("upgrade test user: %v", err)
	}
	if _, err := fbRepo.UpdateVersioned(ctx, created.ID, userID, 2, func(fb *domain.Flipbook) {
		fb.Visibility = "unlisted"
		fb.PublishStatus = "unlisted"
	}); err != nil {
		t.Fatalf("publish unlisted: %v", err)
	}
	shareLink, err := shares.Create(ctx, repository.CreateShareInput{
		UserID:       userID,
		ResourceType: domain.ShareResourceEbook,
		ResourceID:   created.ID,
		Label:        "Neon Share Test",
		AccessMode:   domain.ShareAccessPublic,
	})
	if err != nil {
		t.Fatalf("shares.Create: %v", err)
	}
	if shareLink.ID == "" || shareLink.Token == "" {
		t.Fatalf("expected valid shareLink, got %+v", shareLink)
	}

	// BulkDelete uses UUID array cleanly.
	deleted, err := fbRepo.BulkDelete(ctx, []string{created.ID, "not-a-uuid"}, userID)
	if err != nil || len(deleted) != 1 || deleted[0] != created.ID {
		t.Fatalf("unexpected BulkDelete result: deleted=%v err=%v", deleted, err)
	}

	// DeleteAccountCascade cleans up profile cleanly so GetByID returns NotFound.
	if err := txm.WithTx(ctx, func(c context.Context) error {
		return users.DeleteAccountCascade(c, userID)
	}); err != nil {
		t.Fatalf("DeleteAccountCascade: %v", err)
	}
	if _, err := users.GetByID(ctx, userID); err == nil {
		t.Fatal("expected user to be deleted after DeleteAccountCascade")
	}
}
