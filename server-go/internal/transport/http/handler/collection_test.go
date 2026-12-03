package handler

import (
	"context"
	"testing"

	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/util"
)

func TestCollectionRepo_CRUDDepthCycleSafeDeleteAndBulkMoveIDOR(t *testing.T) {
	ctx := context.Background()
	txm := postgres.NewTxManager(nil)
	fbRepo := repository.NewFlipbookRepo(txm)
	colRepo := repository.NewCollectionRepo(txm, fbRepo)

	userA := "user_a"
	userB := "user_b"

	// 1. Create root folder + duplicate sibling rejection (case-insensitive)
	root, err := colRepo.Create(ctx, userA, "", nil, "Grade 6 Science", "blue")
	if err != nil {
		t.Fatalf("create root folder: %v", err)
	}
	if _, err := colRepo.Create(ctx, userA, "", nil, "grade 6 science", "emerald"); err == nil {
		t.Fatalf("expected duplicate sibling folder name rejected")
	}

	// 2. Nesting up to max depth 3, rejecting depth 4
	lvl2, err := colRepo.Create(ctx, userA, "", &root.ID, "Physics", "emerald")
	if err != nil {
		t.Fatalf("create depth 2: %v", err)
	}
	lvl3, err := colRepo.Create(ctx, userA, "", &lvl2.ID, "Circuits", "amber")
	if err != nil {
		t.Fatalf("create depth 3: %v", err)
	}
	if _, err := colRepo.Create(ctx, userA, "", &lvl3.ID, "Too Deep", "slate"); err == nil {
		t.Fatalf("expected depth 4 rejected")
	}

	// 3. Cycle prevention: self-parent and moving root into its own descendant lvl2
	if _, err := colRepo.Update(ctx, userA, "", root.ID, nil, nil, &root.ID, true); err == nil {
		t.Fatalf("expected self-parent cycle rejected")
	}
	if _, err := colRepo.Update(ctx, userA, "", root.ID, nil, nil, &lvl2.ID, true); err == nil {
		t.Fatalf("expected ancestor-into-descendant cycle rejected")
	}

	// 4. Create ebooks for userA and userB, bulk move userA's book into lvl3, reject userB IDOR
	bookA, err := fbRepo.Create(ctx, domain.Flipbook{
		ID: util.NewUUIDv4(), UserID: userA, Title: "Book A", Visibility: "private",
	})
	if err != nil {
		t.Fatalf("create bookA: %v", err)
	}
	bookB, err := fbRepo.Create(ctx, domain.Flipbook{
		ID: util.NewUUIDv4(), UserID: userB, Title: "Book B", Visibility: "private",
	})
	if err != nil {
		t.Fatalf("create bookB: %v", err)
	}

	moved, err := colRepo.MoveFlipbooks(ctx, userA, "", []string{bookA.ID}, &lvl3.ID)
	if err != nil || moved != 1 {
		t.Fatalf("expected MoveFlipbooks=1, got %d err=%v", moved, err)
	}

	// IDOR: userA cannot move userB's book or move into userB's folder
	if _, err := colRepo.MoveFlipbooks(ctx, userA, "", []string{bookA.ID, bookB.ID}, &root.ID); err == nil {
		t.Fatalf("expected IDOR error when moving another user's flipbook")
	}
	colB, err := colRepo.Create(ctx, userB, "", nil, "User B Folder", "slate")
	if err != nil {
		t.Fatalf("create colB: %v", err)
	}
	if _, err := colRepo.MoveFlipbooks(ctx, userA, "", []string{bookA.ID}, &colB.ID); err == nil {
		t.Fatalf("expected IDOR error when moving into another user's folder")
	}

	// 5. List returns live counts in one call
	listed, err := colRepo.List(ctx, userA, "")
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if listed.TotalCount != 1 || listed.UnfiledCount != 0 {
		t.Fatalf("unexpected counts: total=%d unfiled=%d", listed.TotalCount, listed.UnfiledCount)
	}

	// 6. Safe delete: deleting lvl3 unfiles bookA without deleting bookA
	if err := colRepo.Delete(ctx, userA, "", lvl3.ID); err != nil {
		t.Fatalf("Delete lvl3: %v", err)
	}
	afterDelete, err := fbRepo.GetByIDOrSlug(ctx, bookA.ID)
	if err != nil || afterDelete.CollectionID != nil {
		t.Fatalf("expected bookA unfiled (collectionId=nil) after folder delete, got %+v err=%v", afterDelete.CollectionID, err)
	}
}
