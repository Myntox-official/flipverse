package repository

import (
	"context"
	"sort"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/util"
)

// CategoryRepo manages workspace-scoped categories and ebook_categories links.
type CategoryRepo struct {
	txm        *postgres.TxManager
	mu         sync.RWMutex
	categories map[string]domain.Category
	links      map[string][]string // ebookID -> []categoryID
}

// NewCategoryRepo constructs a CategoryRepo.
func NewCategoryRepo(txm *postgres.TxManager) *CategoryRepo {
	return &CategoryRepo{
		txm:        txm,
		categories: make(map[string]domain.Category),
		links:      make(map[string][]string),
	}
}

func slugifyCategory(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	var b strings.Builder
	prevDash := false
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return "category"
	}
	if len(out) > 64 {
		out = out[:64]
	}
	return out
}

func (r *CategoryRepo) List(ctx context.Context, userID, orgID string) ([]domain.Category, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		counts := make(map[string]int)
		for _, catIDs := range r.links {
			for _, cid := range catIDs {
				counts[cid]++
			}
		}
		out := make([]domain.Category, 0)
		for _, c := range r.categories {
			if orgID != "" {
				if c.OrganizationID == nil || *c.OrganizationID != orgID {
					continue
				}
			} else if c.UserID != userID || c.OrganizationID != nil {
				continue
			}
			c.EbookCount = counts[c.ID]
			out = append(out, c)
		}
		sort.Slice(out, func(i, j int) bool {
			return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
		})
		return out, nil
	}

	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "categories_db", time.Since(t0)) }()

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	rows, err := conn.Query(qCtx, `
		SELECT
			c.id::text,
			c.user_id,
			c.organization_id::text,
			c.name,
			c.slug,
			c.color,
			COUNT(f.id)::int AS ebook_count,
			c.created_at::text
		FROM public.categories c
		LEFT JOIN public.ebook_categories ec ON ec.category_id = c.id
		LEFT JOIN public.flipbooks f ON f.id = ec.ebook_id AND f.deleted_at IS NULL
		WHERE (
			($2 <> '' AND c.organization_id = NULLIF($2, '')::uuid)
			OR ($2 = '' AND c.user_id = $1 AND c.organization_id IS NULL)
		)
		GROUP BY c.id
		ORDER BY lower(c.name) ASC`,
		userID, orgID,
	)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()

	out := make([]domain.Category, 0)
	for rows.Next() {
		var c domain.Category
		if err := rows.Scan(&c.ID, &c.UserID, &c.OrganizationID, &c.Name, &c.Slug, &c.Color, &c.EbookCount, &c.CreatedAt); err != nil {
			return nil, postgres.MapError(err, "")
		}
		out = append(out, c)
	}
	return out, nil
}

func (r *CategoryRepo) Create(ctx context.Context, userID, orgID, name, color string) (domain.Category, error) {
	trimmed := strings.TrimSpace(name)
	if len(trimmed) == 0 || len(trimmed) > 48 {
		return domain.Category{}, apperr.Validation("Category name must be 1 to 48 characters.", apperr.FieldError{
			Field: "name", Code: "INVALID_LENGTH", Message: "1 to 48 characters required",
		})
	}
	if color == "" {
		color = "blue"
	}
	if !isValidCollectionColor(color) {
		return domain.Category{}, apperr.Validation("Invalid category color.", apperr.FieldError{
			Field: "color", Code: "INVALID_COLOR", Message: "invalid color",
		})
	}
	slug := slugifyCategory(trimmed)
	scopeOrg := normalizeCollectionScope(orgID)

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		for _, existing := range r.categories {
			sameScope := (orgID == "" && existing.OrganizationID == nil && existing.UserID == userID) ||
				(orgID != "" && existing.OrganizationID != nil && *existing.OrganizationID == orgID)
			if sameScope && strings.EqualFold(existing.Name, trimmed) {
				return domain.Category{}, apperr.New(409, apperr.CodeConflict, "A category with this name already exists.")
			}
		}
		c := domain.Category{
			ID:             util.NewUUIDv4(),
			UserID:         userID,
			OrganizationID: scopeOrg,
			Name:           trimmed,
			Slug:           slug,
			Color:          color,
			CreatedAt:      time.Now().UTC().Format(time.RFC3339),
		}
		r.categories[c.ID] = c
		return c, nil
	}

	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "categories_db", time.Since(t0)) }()

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	var c domain.Category
	err := conn.QueryRow(qCtx, `
		INSERT INTO public.categories (user_id, organization_id, name, slug, color)
		VALUES ($1, NULLIF($2, '')::uuid, $3, $4, $5)
		RETURNING id::text, user_id, organization_id::text, name, slug, color, created_at::text`,
		userID, orgID, trimmed, slug, color,
	).Scan(&c.ID, &c.UserID, &c.OrganizationID, &c.Name, &c.Slug, &c.Color, &c.CreatedAt)
	if err != nil {
		return domain.Category{}, postgres.MapError(err, "A category with this name already exists.")
	}
	return c, nil
}

func (r *CategoryRepo) Update(ctx context.Context, userID, orgID, id string, name, color *string) (domain.Category, error) {
	if !util.IsUUID(id) {
		return domain.Category{}, apperr.BadRequest("Invalid category ID.")
	}
	if name != nil {
		t := strings.TrimSpace(*name)
		if len(t) == 0 || len(t) > 48 {
			return domain.Category{}, apperr.Validation("Category name must be 1 to 48 characters.", apperr.FieldError{
				Field: "name", Code: "INVALID_LENGTH", Message: "1 to 48 characters required",
			})
		}
	}
	if color != nil && !isValidCollectionColor(*color) {
		return domain.Category{}, apperr.Validation("Invalid category color.", apperr.FieldError{
			Field: "color", Code: "INVALID_COLOR", Message: "invalid color",
		})
	}

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		c, ok := r.categories[id]
		if !ok {
			return domain.Category{}, apperr.NotFound("Category not found.")
		}
		if orgID != "" {
			if c.OrganizationID == nil || *c.OrganizationID != orgID {
				return domain.Category{}, apperr.Forbidden(apperr.CodeForbidden, "Category does not belong to this workspace.")
			}
		} else if c.UserID != userID || c.OrganizationID != nil {
			return domain.Category{}, apperr.Forbidden(apperr.CodeForbidden, "Category does not belong to your workspace.")
		}
		if name != nil {
			t := strings.TrimSpace(*name)
			for _, other := range r.categories {
				sameScope := (orgID == "" && other.OrganizationID == nil && other.UserID == userID) ||
					(orgID != "" && other.OrganizationID != nil && *other.OrganizationID == orgID)
				if other.ID != id && sameScope && strings.EqualFold(other.Name, t) {
					return domain.Category{}, apperr.New(409, apperr.CodeConflict, "A category with this name already exists.")
				}
			}
			c.Name = t
			c.Slug = slugifyCategory(t)
		}
		if color != nil {
			c.Color = *color
		}
		r.categories[id] = c
		return c, nil
	}

	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "categories_db", time.Since(t0)) }()

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	var slugPtr *string
	if name != nil {
		s := slugifyCategory(*name)
		slugPtr = &s
	}

	var c domain.Category
	err := conn.QueryRow(qCtx, `
		UPDATE public.categories
		SET
			name = COALESCE(NULLIF(btrim($4), ''), name),
			slug = COALESCE(NULLIF($5, ''), slug),
			color = COALESCE(NULLIF($6, ''), color)
		WHERE id = $1::uuid AND (
			($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
			OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
		)
		RETURNING id::text, user_id, organization_id::text, name, slug, color, created_at::text`,
		id, userID, orgID, name, slugPtr, color,
	).Scan(&c.ID, &c.UserID, &c.OrganizationID, &c.Name, &c.Slug, &c.Color, &c.CreatedAt)
	if err != nil {
		return domain.Category{}, postgres.MapError(err, "A category with this name already exists.")
	}
	return c, nil
}

func (r *CategoryRepo) Delete(ctx context.Context, userID, orgID, id string) error {
	if !util.IsUUID(id) {
		return apperr.BadRequest("Invalid category ID.")
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		c, ok := r.categories[id]
		if !ok {
			return apperr.NotFound("Category not found.")
		}
		if orgID != "" {
			if c.OrganizationID == nil || *c.OrganizationID != orgID {
				return apperr.Forbidden(apperr.CodeForbidden, "Category does not belong to this workspace.")
			}
		} else if c.UserID != userID || c.OrganizationID != nil {
			return apperr.Forbidden(apperr.CodeForbidden, "Category does not belong to your workspace.")
		}
		delete(r.categories, id)
		for ebookID, ids := range r.links {
			filtered := make([]string, 0, len(ids))
			for _, cid := range ids {
				if cid != id {
					filtered = append(filtered, cid)
				}
			}
			r.links[ebookID] = filtered
		}
		return nil
	}

	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "categories_db", time.Since(t0)) }()

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	tag, err := conn.Exec(qCtx, `
		DELETE FROM public.categories
		WHERE id = $1::uuid AND (
			($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
			OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
		)`,
		id, userID, orgID,
	)
	if err != nil {
		return postgres.MapError(err, "")
	}
	if tag.RowsAffected() == 0 {
		return apperr.NotFound("Category not found.")
	}
	return nil
}

// SetEbookCategories atomically replaces an ebook's assigned categories (max 10) after validating scope ownership.
func (r *CategoryRepo) SetEbookCategories(ctx context.Context, userID, orgID, ebookID string, categoryIDs []string) ([]domain.Category, error) {
	seen := make(map[string]struct{}, len(categoryIDs))
	dedup := make([]string, 0, len(categoryIDs))
	for _, cid := range categoryIDs {
		cid = strings.TrimSpace(cid)
		if cid == "" {
			continue
		}
		if !util.IsUUID(cid) {
			return nil, apperr.BadRequest("Invalid category ID.")
		}
		if _, exists := seen[cid]; !exists {
			seen[cid] = struct{}{}
			dedup = append(dedup, cid)
		}
	}
	if len(dedup) > 10 {
		return nil, apperr.Validation("An ebook can have at most 10 categories.", apperr.FieldError{
			Field: "categoryIds", Code: "TOO_MANY_CATEGORIES", Message: "maximum 10 categories",
		})
	}

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		out := make([]domain.Category, 0, len(dedup))
		for _, cid := range dedup {
			c, ok := r.categories[cid]
			if !ok {
				return nil, apperr.BadRequest("Category not found.")
			}
			if orgID != "" {
				if c.OrganizationID == nil || *c.OrganizationID != orgID {
					return nil, apperr.Forbidden(apperr.CodeForbidden, "Category does not belong to this workspace.")
				}
			} else if c.UserID != userID || c.OrganizationID != nil {
				return nil, apperr.Forbidden(apperr.CodeForbidden, "Category does not belong to your workspace.")
			}
			out = append(out, c)
		}
		r.links[ebookID] = dedup
		return out, nil
	}

	qCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	out := make([]domain.Category, 0, len(dedup))
	err := r.txm.WithTx(qCtx, func(txCtx context.Context) error {
		txConn := r.txm.Conn(txCtx)
		if _, err := txConn.Exec(txCtx, `DELETE FROM public.ebook_categories WHERE ebook_id = $1::uuid`, ebookID); err != nil {
			return postgres.MapError(err, "")
		}

		if len(dedup) > 0 {
			rows, err := txConn.Query(txCtx, `
				SELECT id::text, user_id, organization_id::text, name, slug, color, created_at::text
				FROM public.categories
				WHERE id = ANY($1::uuid[]) AND (
					($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
					OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
				)`,
				dedup, userID, orgID,
			)
			if err != nil {
				return postgres.MapError(err, "")
			}
			for rows.Next() {
				var c domain.Category
				if err := rows.Scan(&c.ID, &c.UserID, &c.OrganizationID, &c.Name, &c.Slug, &c.Color, &c.CreatedAt); err != nil {
					rows.Close()
					return postgres.MapError(err, "")
				}
				out = append(out, c)
			}
			rows.Close()
			if len(out) != len(dedup) {
				return apperr.Forbidden(apperr.CodeForbidden, "One or more categories do not belong to this workspace.")
			}
			for _, cid := range dedup {
				if _, err := txConn.Exec(txCtx, `INSERT INTO public.ebook_categories (ebook_id, category_id) VALUES ($1::uuid, $2::uuid)`, ebookID, cid); err != nil {
					return postgres.MapError(err, "")
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// AttachCategoriesToFlipbooks loads categories for all supplied flipbooks in one batch query.
func (r *CategoryRepo) AttachCategoriesToFlipbooks(ctx context.Context, books []domain.Flipbook) {
	if len(books) == 0 {
		return
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		for i := range books {
			cids := r.links[books[i].ID]
			if len(cids) == 0 {
				continue
			}
			cats := make([]domain.Category, 0, len(cids))
			for _, cid := range cids {
				if c, ok := r.categories[cid]; ok {
					cats = append(cats, c)
				}
			}
			books[i].Categories = cats
		}
		return
	}

	ids := make([]string, 0, len(books))
	for _, b := range books {
		if util.IsUUID(b.ID) {
			ids = append(ids, b.ID)
		}
	}
	if len(ids) == 0 {
		return
	}
	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "attach_categories_db", time.Since(t0)) }()

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	rows, err := conn.Query(qCtx, `
		SELECT ec.ebook_id::text, c.id::text, c.name, c.slug, c.color
		FROM public.ebook_categories ec
		JOIN public.categories c ON c.id = ec.category_id
		WHERE ec.ebook_id = ANY($1::uuid[])
		ORDER BY lower(c.name) ASC`,
		ids,
	)
	if err != nil {
		return
	}
	defer rows.Close()

	byBook := make(map[string][]domain.Category)
	for rows.Next() {
		var bookID string
		var c domain.Category
		if err := rows.Scan(&bookID, &c.ID, &c.Name, &c.Slug, &c.Color); err == nil {
			byBook[bookID] = append(byBook[bookID], c)
		}
	}
	for i := range books {
		if cats, ok := byBook[books[i].ID]; ok {
			books[i].Categories = cats
		}
	}
}
