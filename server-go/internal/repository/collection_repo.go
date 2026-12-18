package repository

import (
	"context"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
	"golang.org/x/sync/errgroup"
)

const MaxCollectionDepth = 3

// CollectionRepo manages hierarchical ebook folders in Neon Postgres (with in-memory fallback when pool is nil).
type CollectionRepo struct {
	txm         *postgres.TxManager
	flipbooks   *FlipbookRepo
	mu          sync.RWMutex
	collections map[string]domain.Collection
}

// NewCollectionRepo constructs a CollectionRepo.
func NewCollectionRepo(txm *postgres.TxManager, flipbooks *FlipbookRepo) *CollectionRepo {
	return &CollectionRepo{
		txm:         txm,
		flipbooks:   flipbooks,
		collections: make(map[string]domain.Collection),
	}
}

func isValidCollectionColor(c string) bool {
	switch c {
	case "blue", "coral", "tangerine", "rose", "amber", "blush", "sand", "emerald", "teal", "slate":
		return true
	default:
		return false
	}
}

func normalizeCollectionScope(orgID string) *string {
	trimmed := strings.TrimSpace(orgID)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

// List returns all collections in the caller's scope with live book counts in a single SQL query (zero N+1).
func (r *CollectionRepo) List(ctx context.Context, userID, orgID string) (domain.CollectionListResponse, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		var out []domain.Collection
		books, _, _ := r.flipbooks.List(ctx, FlipbookListOptions{UserID: userID, Mine: true})
		counts := make(map[string]int)
		totalCount := 0
		unfiledCount := 0
		for _, b := range books {
			if orgID != "" && (b.OrgID == nil || *b.OrgID != orgID) && b.WorkspaceID != orgID {
				continue
			}
			if orgID == "" && b.OrgID != nil && *b.OrgID != "" {
				continue
			}
			totalCount++
			if b.CollectionID == nil || *b.CollectionID == "" {
				unfiledCount++
			} else {
				counts[*b.CollectionID]++
			}
		}
		for _, c := range r.collections {
			if orgID != "" {
				if c.OrganizationID == nil || *c.OrganizationID != orgID {
					continue
				}
			} else if c.UserID != userID || c.OrganizationID != nil {
				continue
			}
			c.BookCount = counts[c.ID]
			c.Depth = r.memDepthLocked(c.ID)
			out = append(out, c)
		}
		if out == nil {
			out = []domain.Collection{}
		}
		return domain.CollectionListResponse{
			Collections:  out,
			TotalCount:   totalCount,
			UnfiledCount: unfiledCount,
		}, nil
	}

	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "collections_db", time.Since(t0)) }()

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	var totalCount, unfiledCount int
	var list []domain.Collection

	fetchCounts := func(cCtx context.Context) error {
		return conn.QueryRow(cCtx, `
		SELECT
			COUNT(*)::int,
			COUNT(*) FILTER (WHERE collection_id IS NULL)::int
		FROM public.flipbooks
		WHERE deleted_at IS NULL AND (
			($2 <> '' AND (workspace_id = NULLIF($2, '')::uuid OR org_id = NULLIF($2, '')::uuid))
			OR ($2 = '' AND user_id = $1 AND org_id IS NULL)
		)`, userID, orgID,
		).Scan(&totalCount, &unfiledCount)
	}

	fetchTree := func(cCtx context.Context) error {
		rows, err := conn.Query(cCtx, `
		WITH RECURSIVE tree AS (
			SELECT id, user_id, organization_id, parent_id, name, color, created_at, updated_at, 1 AS depth
			FROM public.collections
			WHERE parent_id IS NULL AND (
				($2 <> '' AND organization_id = NULLIF($2, '')::uuid)
				OR ($2 = '' AND user_id = $1 AND organization_id IS NULL)
			)
			UNION ALL
			SELECT c.id, c.user_id, c.organization_id, c.parent_id, c.name, c.color, c.created_at, c.updated_at, t.depth + 1
			FROM public.collections c
			JOIN tree t ON c.parent_id = t.id
			WHERE t.depth < 3
		)
		SELECT t.id::text, t.user_id, t.organization_id::text, t.parent_id::text, t.name, t.color, t.depth,
		       COUNT(f.id)::int AS book_count, t.created_at, t.updated_at
		FROM tree t
		LEFT JOIN public.flipbooks f
			ON f.collection_id = t.id AND f.deleted_at IS NULL
		GROUP BY t.id, t.user_id, t.organization_id, t.parent_id, t.name, t.color, t.depth, t.created_at, t.updated_at
		ORDER BY t.depth ASC, lower(t.name) ASC`,
			userID, orgID,
		)
		if err != nil {
			return err
		}
		defer rows.Close()

		local := make([]domain.Collection, 0)
		for rows.Next() {
			var c domain.Collection
			var createdAt, updatedAt time.Time
			if err := rows.Scan(
				&c.ID, &c.UserID, &c.OrganizationID, &c.ParentID, &c.Name, &c.Color, &c.Depth,
				&c.BookCount, &createdAt, &updatedAt,
			); err != nil {
				return err
			}
			c.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
			c.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
			local = append(local, c)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		list = local
		return nil
	}

	if r.txm.InTx(ctx) {
		if err := fetchCounts(qCtx); err != nil {
			return domain.CollectionListResponse{}, postgres.MapError(err, "")
		}
		if err := fetchTree(qCtx); err != nil {
			return domain.CollectionListResponse{}, postgres.MapError(err, "")
		}
	} else {
		g, gCtx := errgroup.WithContext(qCtx)
		g.Go(func() error { return fetchCounts(gCtx) })
		g.Go(func() error { return fetchTree(gCtx) })
		if err := g.Wait(); err != nil {
			return domain.CollectionListResponse{}, postgres.MapError(err, "")
		}
	}

	return domain.CollectionListResponse{
		Collections:  list,
		TotalCount:   totalCount,
		UnfiledCount: unfiledCount,
	}, nil
}

func (r *CollectionRepo) memDepthLocked(id string) int {
	depth := 0
	cur := id
	for cur != "" && depth <= MaxCollectionDepth+2 {
		c, ok := r.collections[cur]
		if !ok {
			break
		}
		depth++
		if c.ParentID == nil {
			break
		}
		cur = *c.ParentID
	}
	return depth
}

func (r *CollectionRepo) memSubtreeHeightLocked(id string) int {
	maxH := 1
	for _, c := range r.collections {
		if c.ParentID != nil && *c.ParentID == id {
			h := 1 + r.memSubtreeHeightLocked(c.ID)
			if h > maxH {
				maxH = h
			}
		}
	}
	return maxH
}

func (r *CollectionRepo) memSameScope(c domain.Collection, userID, orgID string) bool {
	if orgID != "" {
		return c.OrganizationID != nil && *c.OrganizationID == orgID
	}
	return c.UserID == userID && c.OrganizationID == nil
}

// Create inserts a new folder after validating name, color, sibling uniqueness, and max depth 3.
func (r *CollectionRepo) Create(ctx context.Context, userID, orgID string, parentID *string, name, color string) (domain.Collection, error) {
	trimmed := strings.TrimSpace(name)
	if len(trimmed) < 1 || len(trimmed) > 80 {
		return domain.Collection{}, apperr.Validation("Folder name must be 1 to 80 characters.", apperr.FieldError{
			Field: "name", Code: "OUT_OF_RANGE", Message: "must be 1..80 characters",
		})
	}
	if color == "" {
		color = "blue"
	}
	if !isValidCollectionColor(color) {
		return domain.Collection{}, apperr.Validation("Invalid folder color.", apperr.FieldError{
			Field: "color", Code: "INVALID_ENUM", Message: "must be slate, blue, emerald, or amber",
		})
	}
	var cleanParent *string
	if parentID != nil && strings.TrimSpace(*parentID) != "" {
		p := strings.TrimSpace(*parentID)
		cleanParent = &p
	}

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		depth := 1
		if cleanParent != nil {
			parent, ok := r.collections[*cleanParent]
			if !ok || !r.memSameScope(parent, userID, orgID) {
				return domain.Collection{}, apperr.NotFound("Parent folder not found.")
			}
			depth = r.memDepthLocked(*cleanParent) + 1
			if depth > MaxCollectionDepth {
				return domain.Collection{}, apperr.Validation("Folders can only be nested up to 3 levels deep.", apperr.FieldError{
					Field: "parentId", Code: "MAX_DEPTH", Message: "max nesting depth is 3",
				})
			}
		}
		for _, c := range r.collections {
			if !r.memSameScope(c, userID, orgID) {
				continue
			}
			sameParent := (c.ParentID == nil && cleanParent == nil) || (c.ParentID != nil && cleanParent != nil && *c.ParentID == *cleanParent)
			if sameParent && strings.EqualFold(c.Name, trimmed) {
				return domain.Collection{}, apperr.Conflict(apperr.CodeConflict, "A folder with this name already exists here.")
			}
		}
		now := time.Now().UTC().Format(time.RFC3339Nano)
		c := domain.Collection{
			ID:             util.NewUUIDv4(),
			UserID:         userID,
			OrganizationID: normalizeCollectionScope(orgID),
			ParentID:       cleanParent,
			Name:           trimmed,
			Color:          color,
			Depth:          depth,
			CreatedAt:      now,
			UpdatedAt:      now,
		}
		r.collections[c.ID] = c
		return c, nil
	}

	depth := 1
	if cleanParent != nil {
		var pDepth int
		err := conn.QueryRow(ctx, `
			WITH RECURSIVE anc AS (
				SELECT id, parent_id, 1 AS d
				FROM public.collections
				WHERE id = $1::uuid AND (
					($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
					OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
				)
				UNION ALL
				SELECT c.id, c.parent_id, a.d + 1
				FROM public.collections c
				JOIN anc a ON c.id = a.parent_id
				WHERE a.d < 10
			)
			SELECT COALESCE(MAX(d), 0) FROM anc`,
			*cleanParent, userID, orgID,
		).Scan(&pDepth)
		if err != nil || pDepth == 0 {
			return domain.Collection{}, apperr.NotFound("Parent folder not found.")
		}
		depth = pDepth + 1
		if depth > MaxCollectionDepth {
			return domain.Collection{}, apperr.Validation("Folders can only be nested up to 3 levels deep.", apperr.FieldError{
				Field: "parentId", Code: "MAX_DEPTH", Message: "max nesting depth is 3",
			})
		}
	}

	var c domain.Collection
	var createdAt, updatedAt time.Time
	err := conn.QueryRow(ctx, `
		INSERT INTO public.collections (user_id, organization_id, parent_id, name, color)
		VALUES ($1, NULLIF($2, '')::uuid, $3::uuid, $4, $5)
		RETURNING id::text, user_id, organization_id::text, parent_id::text, name, color, created_at, updated_at`,
		userID, orgID, cleanParent, trimmed, color,
	).Scan(&c.ID, &c.UserID, &c.OrganizationID, &c.ParentID, &c.Name, &c.Color, &createdAt, &updatedAt)
	if err != nil {
		return domain.Collection{}, postgres.MapError(err, "")
	}
	c.Depth = depth
	c.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	c.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
	return c, nil
}

// Update renames, recolors, or reparents a folder while preventing cycles and depth > 3.
func (r *CollectionRepo) Update(ctx context.Context, userID, orgID, id string, name, color *string, parentID *string, setParent bool) (domain.Collection, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		c, ok := r.collections[id]
		if !ok || !r.memSameScope(c, userID, orgID) {
			return domain.Collection{}, apperr.NotFound("Folder not found.")
		}
		if name != nil {
			trimmed := strings.TrimSpace(*name)
			if len(trimmed) < 1 || len(trimmed) > 80 {
				return domain.Collection{}, apperr.Validation("Folder name must be 1 to 80 characters.")
			}
			c.Name = trimmed
		}
		if color != nil {
			if !isValidCollectionColor(*color) {
				return domain.Collection{}, apperr.Validation("Invalid folder color.")
			}
			c.Color = *color
		}
		if setParent {
			var cleanParent *string
			if parentID != nil && strings.TrimSpace(*parentID) != "" {
				p := strings.TrimSpace(*parentID)
				if p == id {
					return domain.Collection{}, apperr.Validation("A folder cannot be moved into itself.")
				}
				// Cycle check: walk ancestors of target parent
				cur := p
				for cur != "" {
					if cur == id {
						return domain.Collection{}, apperr.Validation("Cannot move a folder into its own descendant.")
					}
					node, exists := r.collections[cur]
					if !exists || !r.memSameScope(node, userID, orgID) {
						return domain.Collection{}, apperr.NotFound("Target parent folder not found.")
					}
					if node.ParentID == nil {
						break
					}
					cur = *node.ParentID
				}
				parentDepth := r.memDepthLocked(p)
				subH := r.memSubtreeHeightLocked(id)
				if parentDepth+subH > MaxCollectionDepth {
					return domain.Collection{}, apperr.Validation("Moving this folder would exceed the maximum depth of 3.")
				}
				cleanParent = &p
			}
			c.ParentID = cleanParent
		}
		for _, other := range r.collections {
			if other.ID == c.ID || !r.memSameScope(other, userID, orgID) {
				continue
			}
			sameParent := (other.ParentID == nil && c.ParentID == nil) || (other.ParentID != nil && c.ParentID != nil && *other.ParentID == *c.ParentID)
			if sameParent && strings.EqualFold(other.Name, c.Name) {
				return domain.Collection{}, apperr.Conflict(apperr.CodeConflict, "A folder with this name already exists here.")
			}
		}
		c.Depth = r.memDepthLocked(c.ID)
		c.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
		r.collections[c.ID] = c
		return c, nil
	}

	var curName, curColor string
	var curParent *string
	err := conn.QueryRow(ctx, `
		SELECT name, color, parent_id::text
		FROM public.collections
		WHERE id = $1::uuid AND (
			($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
			OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
		)`, id, userID, orgID,
	).Scan(&curName, &curColor, &curParent)
	if err != nil {
		return domain.Collection{}, postgres.MapError(err, "Folder not found.")
	}

	if name != nil {
		trimmed := strings.TrimSpace(*name)
		if len(trimmed) < 1 || len(trimmed) > 80 {
			return domain.Collection{}, apperr.Validation("Folder name must be 1 to 80 characters.")
		}
		curName = trimmed
	}
	if color != nil {
		if !isValidCollectionColor(*color) {
			return domain.Collection{}, apperr.Validation("Invalid folder color.")
		}
		curColor = *color
	}
	if setParent {
		if parentID == nil || strings.TrimSpace(*parentID) == "" {
			curParent = nil
		} else {
			p := strings.TrimSpace(*parentID)
			if p == id {
				return domain.Collection{}, apperr.Validation("A folder cannot be moved into itself.")
			}
			var isCycle bool
			var pDepth int
			if err := conn.QueryRow(ctx, `
				WITH RECURSIVE anc AS (
					SELECT id, parent_id, 1 AS d
					FROM public.collections
					WHERE id = $1::uuid AND (
						($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
						OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
					)
					UNION ALL
					SELECT c.id, c.parent_id, a.d + 1
					FROM public.collections c
					JOIN anc a ON c.id = a.parent_id
					WHERE a.d < 10
				)
				SELECT COALESCE(BOOL_OR(id = $4::uuid), false), COALESCE(MAX(d), 0) FROM anc`,
				p, userID, orgID, id,
			).Scan(&isCycle, &pDepth); err != nil || pDepth == 0 {
				return domain.Collection{}, apperr.NotFound("Target parent folder not found.")
			}
			if isCycle {
				return domain.Collection{}, apperr.Validation("Cannot move a folder into its own descendant.")
			}
			var subH int
			_ = conn.QueryRow(ctx, `
				WITH RECURSIVE sub AS (
					SELECT id, 1 AS h FROM public.collections WHERE id = $1::uuid
					UNION ALL
					SELECT c.id, s.h + 1 FROM public.collections c JOIN sub s ON c.parent_id = s.id WHERE s.h < 10
				)
				SELECT COALESCE(MAX(h), 1) FROM sub`, id,
			).Scan(&subH)
			if pDepth+subH > MaxCollectionDepth {
				return domain.Collection{}, apperr.Validation("Moving this folder would exceed the maximum depth of 3.")
			}
			curParent = &p
		}
	}

	var updated domain.Collection
	var createdAt, updatedAt time.Time
	err = conn.QueryRow(ctx, `
		UPDATE public.collections
		SET name = $1, color = $2, parent_id = $3::uuid, updated_at = now()
		WHERE id = $4::uuid
		RETURNING id::text, user_id, organization_id::text, parent_id::text, name, color, created_at, updated_at`,
		curName, curColor, curParent, id,
	).Scan(&updated.ID, &updated.UserID, &updated.OrganizationID, &updated.ParentID, &updated.Name, &updated.Color, &createdAt, &updatedAt)
	if err != nil {
		return domain.Collection{}, postgres.MapError(err, "")
	}
	updated.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	updated.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
	return updated, nil
}

// Delete removes a folder safely: promotes child folders to its parent_id and moves contained ebooks to Unfiled.
func (r *CollectionRepo) Delete(ctx context.Context, userID, orgID, id string) error {
	return r.txm.WithTx(ctx, func(txCtx context.Context) error {
		conn := r.txm.Conn(txCtx)
		if conn == nil {
			r.mu.Lock()
			c, ok := r.collections[id]
			if !ok || !r.memSameScope(c, userID, orgID) {
				r.mu.Unlock()
				return apperr.NotFound("Folder not found.")
			}
			for k, child := range r.collections {
				if child.ParentID != nil && *child.ParentID == id {
					child.ParentID = c.ParentID
					r.collections[k] = child
				}
			}
			delete(r.collections, id)
			r.mu.Unlock()

			books, _, _ := r.flipbooks.List(txCtx, FlipbookListOptions{UserID: userID, Mine: true})
			for _, b := range books {
				if b.CollectionID != nil && *b.CollectionID == id {
					_, _ = r.flipbooks.UpdateVersioned(txCtx, b.ID, userID, 0, func(fb *domain.Flipbook) {
						fb.CollectionID = nil
					})
				}
			}
			return nil
		}

		var parentID *string
		err := conn.QueryRow(txCtx, `
			SELECT parent_id::text
			FROM public.collections
			WHERE id = $1::uuid AND (
				($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
				OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
			)`, id, userID, orgID,
		).Scan(&parentID)
		if err != nil {
			return postgres.MapError(err, "Folder not found.")
		}
		if _, err := conn.Exec(txCtx, `UPDATE public.collections SET parent_id = $1::uuid, updated_at = now() WHERE parent_id = $2::uuid`, parentID, id); err != nil {
			return postgres.MapError(err, "")
		}
		if _, err := conn.Exec(txCtx, `UPDATE public.flipbooks SET collection_id = NULL, updated_at = now() WHERE collection_id = $1::uuid`, id); err != nil {
			return postgres.MapError(err, "")
		}
		if _, err := conn.Exec(txCtx, `DELETE FROM public.collections WHERE id = $1::uuid`, id); err != nil {
			return postgres.MapError(err, "")
		}
		return nil
	})
}

// MoveFlipbooks atomically moves up to 100 owned/workspace ebooks into target collectionID (or nil for Unfiled).
func (r *CollectionRepo) MoveFlipbooks(ctx context.Context, userID, orgID string, flipbookIDs []string, collectionID *string) (int, error) {
	if len(flipbookIDs) == 0 || len(flipbookIDs) > 100 {
		return 0, apperr.Validation("Provide between 1 and 100 flipbook IDs.")
	}
	var cleanTarget *string
	if collectionID != nil && strings.TrimSpace(*collectionID) != "" {
		t := strings.TrimSpace(*collectionID)
		cleanTarget = &t
	}

	moved := 0
	err := r.txm.WithTx(ctx, func(txCtx context.Context) error {
		conn := r.txm.Conn(txCtx)
		if conn == nil {
			if cleanTarget != nil {
				r.mu.RLock()
				c, ok := r.collections[*cleanTarget]
				r.mu.RUnlock()
				if !ok || !r.memSameScope(c, userID, orgID) {
					return apperr.Forbidden(apperr.CodeForbidden, "Target folder does not belong to your workspace.")
				}
			}
			for _, bid := range flipbookIDs {
				fb, err := r.flipbooks.GetByIDOrSlug(txCtx, bid)
				if err != nil || fb.UserID != userID {
					return apperr.Forbidden(apperr.CodeForbidden, "One or more flipbooks cannot be moved.")
				}
			}
			for _, bid := range flipbookIDs {
				if _, err := r.flipbooks.UpdateVersioned(txCtx, bid, userID, 0, func(fb *domain.Flipbook) {
					fb.CollectionID = cleanTarget
				}); err != nil {
					return err
				}
				moved++
			}
			return nil
		}

		if cleanTarget != nil {
			var exists bool
			if err := conn.QueryRow(txCtx, `
				SELECT EXISTS(
					SELECT 1 FROM public.collections
					WHERE id = $1::uuid AND (
						($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
						OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
					)
				)`, *cleanTarget, userID, orgID,
			).Scan(&exists); err != nil || !exists {
				return apperr.Forbidden(apperr.CodeForbidden, "Target folder does not belong to your workspace.")
			}
		}

		tag, err := conn.Exec(txCtx, `
			UPDATE public.flipbooks
			SET collection_id = $1::uuid, updated_at = now()
			WHERE id = ANY($2::uuid[]) AND deleted_at IS NULL AND (
				($4 <> '' AND (workspace_id = NULLIF($4, '')::uuid OR org_id = NULLIF($4, '')::uuid))
				OR ($4 = '' AND user_id = $3 AND org_id IS NULL)
			)`, cleanTarget, flipbookIDs, userID, orgID,
		)
		if err != nil {
			return postgres.MapError(err, "")
		}
		if int(tag.RowsAffected()) != len(flipbookIDs) {
			return apperr.Forbidden(apperr.CodeForbidden, "One or more flipbooks do not belong to your workspace.")
		}
		moved = int(tag.RowsAffected())
		return nil
	})
	return moved, err
}
