package handler

import (
	"context"
	"testing"
	"time"

	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/util"
)

func TestSharingRepo_PolymorphicIDORPasscodeExpiryAndMaxViews(t *testing.T) {
	ctx := context.Background()
	txm := postgres.NewTxManager(nil)
	fbRepo := repository.NewFlipbookRepo(txm)
	colRepo := repository.NewCollectionRepo(txm, fbRepo)
	shareRepo := repository.NewSharingRepo(txm, fbRepo, colRepo)

	userA := "user_share_a"
	userB := "user_share_b"

	book, err := fbRepo.Create(ctx, domain.Flipbook{
		ID:            util.NewUUIDv4(),
		UserID:        userA,
		Title:         "Polymorphic Book",
		Visibility:    "unlisted",
		PublishStatus: "published",
		Pages: []any{
			map[string]any{"pageNumber": 1},
			map[string]any{"pageNumber": 2},
			map[string]any{"pageNumber": 3},
		},
	})
	if err != nil {
		t.Fatalf("create book: %v", err)
	}
	col, err := colRepo.Create(ctx, userA, "", nil, "Shared Folder", "blue")
	if err != nil {
		t.Fatalf("create folder: %v", err)
	}

	// 1. Polymorphic creation: ebook, chapter (pages 2..3), collection
	ebookLink, err := shareRepo.Create(ctx, repository.CreateShareInput{
		UserID:       userA,
		ResourceType: domain.ShareResourceEbook,
		ResourceID:   book.ID,
		AccessMode:   domain.ShareAccessPublic,
	})
	if err != nil {
		t.Fatalf("create ebook share: %v", err)
	}

	startP, endP := 2, 3
	maxV := 1
	chapterLink, err := shareRepo.Create(ctx, repository.CreateShareInput{
		UserID:           userA,
		ResourceType:     domain.ShareResourceChapter,
		ResourceID:       book.ID,
		AccessMode:       domain.ShareAccessPasscode,
		Passcode:         "secret123",
		ChapterStartPage: &startP,
		ChapterEndPage:   &endP,
		MaxViews:         &maxV,
	})
	if err != nil {
		t.Fatalf("create chapter share: %v", err)
	}

	colLink, err := shareRepo.Create(ctx, repository.CreateShareInput{
		UserID:            userA,
		ResourceType:      domain.ShareResourceCollection,
		ResourceID:        col.ID,
		IncludeSubfolders: true,
	})
	if err != nil {
		t.Fatalf("create collection share: %v", err)
	}

	// 2. IDOR denial: userB cannot share userA's ebook or folder
	if _, err := shareRepo.Create(ctx, repository.CreateShareInput{
		UserID:       userB,
		ResourceType: domain.ShareResourceEbook,
		ResourceID:   book.ID,
	}); err == nil {
		t.Fatalf("expected IDOR error for userB sharing userA's ebook")
	}
	if _, err := shareRepo.Create(ctx, repository.CreateShareInput{
		UserID:       userB,
		ResourceType: domain.ShareResourceCollection,
		ResourceID:   col.ID,
	}); err == nil {
		t.Fatalf("expected IDOR error for userB sharing userA's folder")
	}

	// 3. Public resolve strips owner PII
	resolvedEbook, err := shareRepo.Resolve(ctx, ebookLink.Token, "", "", false)
	if err != nil || resolvedEbook.Flipbook == nil {
		t.Fatalf("resolve ebook share: %v", err)
	}
	if resolvedEbook.Flipbook.UserID != "" || resolvedEbook.Flipbook.CreatedBy != "" {
		t.Fatalf("expected owner PII stripped from public share response, got %+v", resolvedEbook.Flipbook)
	}

	// 4. Passcode gating + chapter slicing + maxViews=1 enforcement
	lockedRes, err := shareRepo.Resolve(ctx, chapterLink.Token, "", "", false)
	if err != nil || !lockedRes.RequiresPasscode || lockedRes.Flipbook != nil {
		t.Fatalf("expected requiresPasscode=true without flipbook body, got %+v err=%v", lockedRes, err)
	}
	if _, err := shareRepo.Unlock(ctx, chapterLink.Token, "wrongpass"); err == nil {
		t.Fatalf("expected wrong passcode rejected")
	}
	if _, err := shareRepo.Unlock(ctx, chapterLink.Token, "secret123"); err != nil {
		t.Fatalf("expected right passcode accepted: %v", err)
	}
	unlockedRes, err := shareRepo.Resolve(ctx, chapterLink.Token, "", "", true)
	if err != nil || unlockedRes.Flipbook == nil || len(unlockedRes.Flipbook.Pages) != 2 {
		t.Fatalf("expected 2 sliced chapter pages, got %+v err=%v", unlockedRes, err)
	}
	// 2nd view exceeds maxViews=1
	if _, err := shareRepo.Resolve(ctx, chapterLink.Token, "", "", true); err == nil {
		t.Fatalf("expected maxViews=1 limit enforced on second resolve")
	}

	// 5. Collection resolve + expiry check
	resolvedCol, err := shareRepo.Resolve(ctx, colLink.Token, "", "", false)
	if err != nil || resolvedCol.Collection == nil || resolvedCol.Collection.Name != "Shared Folder" {
		t.Fatalf("resolve collection share: %+v err=%v", resolvedCol, err)
	}
	past := time.Now().UTC().Add(-time.Minute)
	expLink, err := shareRepo.Create(ctx, repository.CreateShareInput{
		UserID:       userA,
		ResourceType: domain.ShareResourceEbook,
		ResourceID:   book.ID,
		ExpiresAt:    &past,
	})
	if err != nil {
		t.Fatalf("create expired link: %v", err)
	}
	if _, err := shareRepo.Resolve(ctx, expLink.Token, "", "", false); err == nil {
		t.Fatalf("expected expired share link rejected")
	}

	// 6. Update existing share link without consuming daily quota + Revoke invalidates Resolve
	beforeUpdate := shareRepo.SharesUsedToday(ctx, userA)
	falseVal := false
	updatedLink, err := shareRepo.Update(ctx, userA, "", ebookLink.ID, repository.UpdateShareInput{
		AllowDownload: &falseVal,
	})
	if err != nil || updatedLink.AllowDownload {
		t.Fatalf("expected AllowDownload updated to false, got %+v err=%v", updatedLink, err)
	}
	if afterUpdate := shareRepo.SharesUsedToday(ctx, userA); afterUpdate != beforeUpdate {
		t.Fatalf("expected Update to consume 0 daily quota: before=%d after=%d", beforeUpdate, afterUpdate)
	}
	if err := shareRepo.Revoke(ctx, userA, "", ebookLink.ID); err != nil {
		t.Fatalf("Revoke: %v", err)
	}
	if _, err := shareRepo.Resolve(ctx, ebookLink.Token, "", "", false); err == nil {
		t.Fatalf("expected revoked share link rejected on Resolve")
	}
}
