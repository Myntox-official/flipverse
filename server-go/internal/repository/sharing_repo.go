package repository

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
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

// CreateShareInput defines validated parameters for minting a polymorphic share link.
type CreateShareInput struct {
	UserID              string
	OrgID               string
	ResourceType        domain.ShareResourceType
	ResourceID          string
	Label               string
	AccessMode          domain.ShareAccessMode
	Passcode            string
	AllowDownload       bool
	AllowPrint          bool
	AllowEmbed          bool
	AllowedEmbedOrigins []string
	IncludeSubfolders   bool
	ChapterStartPage    *int
	ChapterEndPage      *int
	AllowedEmails       []string
	ExpiresAt           *time.Time
	MaxViews            *int
}

// UpdateShareInput defines mutable settings for an existing active share link (quota-free).
type UpdateShareInput struct {
	Label                  *string
	AccessMode             *domain.ShareAccessMode
	Passcode               *string
	AllowDownload          *bool
	AllowPrint             *bool
	AllowEmbed             *bool
	AllowedEmbedOrigins    []string
	HasAllowedEmbedOrigins bool
	IncludeSubfolders      *bool
	AllowedEmails          []string
	HasAllowedEmails       bool
	ExpiresAt              *time.Time
	ClearExpiresAt         bool
	MaxViews               *int
	ClearMaxViews          bool
}

func normalizeEmailList(emails []string) []string {
	if len(emails) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(emails))
	out := make([]string, 0, len(emails))
	for _, raw := range emails {
		e := strings.ToLower(strings.TrimSpace(raw))
		if e == "" || !strings.Contains(e, "@") {
			continue
		}
		if _, exists := seen[e]; exists {
			continue
		}
		seen[e] = struct{}{}
		out = append(out, e)
	}
	return out
}

func normalizeOriginList(origins []string) []string {
	if len(origins) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(origins))
	out := make([]string, 0, len(origins))
	for _, raw := range origins {
		o, ok := util.NormalizeOrigin(raw)
		if !ok {
			continue
		}
		if _, exists := seen[o]; exists {
			continue
		}
		seen[o] = struct{}{}
		out = append(out, o)
	}
	return out
}

// SharingRepo manages polymorphic share_links and atomic share_daily_quotas in Neon Postgres (with in-memory fallback).
type SharingRepo struct {
	txm             *postgres.TxManager
	flipbooks       *FlipbookRepo
	collections     *CollectionRepo
	mu              sync.RWMutex
	links           map[string]domain.ShareLink
	byID            map[string]string
	dailyQuotas     map[string]int
	onShareMutation func(userID string)
}

// SetShareMutationCallback registers an optional hook invoked after a user creates a share link.
func (r *SharingRepo) SetShareMutationCallback(fn func(userID string)) {
	r.mu.Lock()
	r.onShareMutation = fn
	r.mu.Unlock()
}

func (r *SharingRepo) notifyShareMutation(userID string) {
	if userID == "" {
		return
	}
	r.mu.RLock()
	fn := r.onShareMutation
	r.mu.RUnlock()
	if fn != nil {
		fn(userID)
	}
}

// NewSharingRepo constructs a SharingRepo.
func NewSharingRepo(txm *postgres.TxManager, flipbooks *FlipbookRepo, collections *CollectionRepo) *SharingRepo {
	return &SharingRepo{
		txm:         txm,
		flipbooks:   flipbooks,
		collections: collections,
		links:       make(map[string]domain.ShareLink),
		byID:        make(map[string]string),
		dailyQuotas: make(map[string]int),
	}
}

func mintShareToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "shr_" + base64.RawURLEncoding.EncodeToString(buf), nil
}

func sanitizePublicBook(fb domain.Flipbook, allowDownload, allowPrint bool) domain.Flipbook {
	fb.UserID = ""
	fb.CreatedBy = ""
	fb.WorkspaceID = ""
	fb.OrgID = nil
	fb.R2Prefix = nil
	fb.AllowDownload = fb.AllowDownload && allowDownload
	fb.AllowPrint = fb.AllowPrint && allowPrint
	return fb
}

func (r *SharingRepo) verifyResourceOwnership(ctx context.Context, userID, orgID string, rType domain.ShareResourceType, rID string) error {
	if !rType.IsValid() || strings.TrimSpace(rID) == "" {
		return apperr.Validation("Valid resourceType and resourceId are required.")
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		switch rType {
		case domain.ShareResourceEbook, domain.ShareResourceChapter:
			fb, err := r.flipbooks.GetByIDOrSlug(ctx, rID)
			if err != nil || fb.UserID != userID {
				return apperr.Forbidden(apperr.CodeForbidden, "You do not own this ebook.")
			}
			return nil
		case domain.ShareResourceCollection:
			res, err := r.collections.List(ctx, userID, orgID)
			if err != nil {
				return err
			}
			for _, c := range res.Collections {
				if c.ID == rID {
					return nil
				}
			}
			return apperr.Forbidden(apperr.CodeForbidden, "You do not own this folder.")
		}
		return apperr.BadRequest("Unsupported resource type.")
	}

	switch rType {
	case domain.ShareResourceEbook, domain.ShareResourceChapter:
		var ok bool
		if err := conn.QueryRow(ctx, `
			SELECT EXISTS(
				SELECT 1 FROM public.flipbooks
				WHERE id = $1::uuid AND deleted_at IS NULL AND (
					user_id = $2
					OR ($3 <> '' AND (workspace_id = NULLIF($3, '')::uuid OR org_id = NULLIF($3, '')::uuid) AND EXISTS (
						SELECT 1 FROM public.workspace_members m
						WHERE m.workspace_id = NULLIF($3, '')::uuid AND m.user_id = $2 AND m.status = 'active'
					))
				)
			)`, rID, userID, orgID,
		).Scan(&ok); err != nil || !ok {
			return apperr.Forbidden(apperr.CodeForbidden, "You do not have permission to share this ebook.")
		}
		return nil
	case domain.ShareResourceCollection:
		var ok bool
		if err := conn.QueryRow(ctx, `
			SELECT EXISTS(
				SELECT 1 FROM public.collections
				WHERE id = $1::uuid AND (
					($3 <> '' AND organization_id = NULLIF($3, '')::uuid AND EXISTS (
						SELECT 1 FROM public.workspace_members m
						WHERE m.workspace_id = NULLIF($3, '')::uuid AND m.user_id = $2 AND m.status = 'active'
					))
					OR ($3 = '' AND user_id = $2 AND organization_id IS NULL)
				)
			)`, rID, userID, orgID,
		).Scan(&ok); err != nil || !ok {
			return apperr.Forbidden(apperr.CodeForbidden, "You do not have permission to share this folder.")
		}
		return nil
	}
	return apperr.BadRequest("Unsupported resource type.")
}

func (r *SharingRepo) resolvePlanAndRole(ctx context.Context, userID, orgID string) (domain.Plan, domain.Role, bool, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		return domain.PlanEnterprise, domain.RoleAdmin, false, nil
	}
	var planStr, roleStr string
	var isSuspended bool
	if orgID != "" {
		if !util.IsUUID(orgID) {
			return domain.PlanFree, domain.RoleViewer, false, apperr.BadRequest("Invalid organization ID.")
		}
		var memberRole, memberStatus *string
		if err := conn.QueryRow(ctx, `
			SELECT COALESCE(p.plan_tier, 'free'),
			       COALESCE(p.role, 'viewer'),
			       COALESCE(p.is_suspended, false),
			       m.role,
			       m.status
			FROM public.profiles p
			INNER JOIN public.workspace_members m
			  ON m.workspace_id = $2::uuid AND m.user_id = p.id
			WHERE p.id = $1
			LIMIT 1`, userID, orgID,
		).Scan(&planStr, &roleStr, &isSuspended, &memberRole, &memberStatus); err != nil {
			return domain.PlanFree, domain.RoleViewer, false, apperr.Forbidden(apperr.CodeForbiddenWorkspace, "You are not a member of this organization.")
		}
		if memberRole == nil || memberStatus == nil || *memberStatus != string(domain.MemberActive) {
			return domain.PlanFree, domain.RoleViewer, true, apperr.Forbidden(apperr.CodeMemberSuspended, "Your organization membership is suspended.")
		}
		return domain.Plan(planStr), domain.Role(*memberRole), isSuspended, nil
	}
	if err := conn.QueryRow(ctx,
		`SELECT COALESCE(plan_tier, 'free'), COALESCE(role, 'viewer'), COALESCE(is_suspended, false)
		 FROM public.profiles WHERE id = $1 LIMIT 1`, userID,
	).Scan(&planStr, &roleStr, &isSuspended); err != nil {
		return domain.PlanFree, domain.RoleViewer, false, nil
	}
	return domain.Plan(planStr), domain.Role(roleStr), isSuspended, nil
}

// Create mints a new polymorphic share link and atomically increments share_daily_quotas for Standard users.
func (r *SharingRepo) Create(ctx context.Context, in CreateShareInput) (domain.ShareLink, error) {
	if in.AccessMode == "" {
		in.AccessMode = domain.ShareAccessPublic
	}
	if !in.AccessMode.IsValid() {
		return domain.ShareLink{}, apperr.Validation("Invalid accessMode.")
	}
	if in.AccessMode == domain.ShareAccessPasscode && len(in.Passcode) < 6 {
		return domain.ShareLink{}, apperr.Validation("Passcode must be at least 6 characters.", apperr.FieldError{
			Field: "passcode", Code: "OUT_OF_RANGE", Message: "minimum length is 6",
		})
	}
	if in.ResourceType == domain.ShareResourceChapter {
		if in.ChapterStartPage == nil || in.ChapterEndPage == nil || *in.ChapterStartPage < 1 || *in.ChapterEndPage < *in.ChapterStartPage {
			return domain.ShareLink{}, apperr.Validation("Valid chapterStartPage and chapterEndPage are required for chapter shares.")
		}
	}

	passHash := ""
	if in.Passcode != "" {
		var err error
		passHash, err = util.HashPasscode(in.Passcode)
		if err != nil {
			return domain.ShareLink{}, apperr.Internal("Failed to hash passcode.", err)
		}
	}
	tok, err := mintShareToken()
	if err != nil {
		return domain.ShareLink{}, apperr.Internal("Failed to generate share token.", err)
	}
	label := strings.TrimSpace(in.Label)
	if label == "" {
		label = "Shared Link"
	}

	var created domain.ShareLink
	err = r.txm.WithTx(ctx, func(txCtx context.Context) error {
		plan, role, isSuspended, err := r.resolvePlanAndRole(txCtx, in.UserID, in.OrgID)
		if err != nil {
			return err
		}
		if isSuspended {
			return apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
		}
		if role == domain.RoleViewer {
			return apperr.Forbidden(apperr.CodeForbidden, "Viewers do not have permission to share.")
		}
		if plan == domain.PlanFree {
			return apperr.Forbidden(apperr.CodePlanUpgrade, "External sharing requires Standard or Enterprise plan.")
		}
		if in.AccessMode == domain.ShareAccessOrgOnly && plan != domain.PlanEnterprise {
			return apperr.Forbidden(apperr.CodePlanUpgrade, "Organization-only sharing requires an Enterprise plan.")
		}
		in.AllowedEmails = normalizeEmailList(in.AllowedEmails)
		in.AllowedEmbedOrigins = normalizeOriginList(in.AllowedEmbedOrigins)
		if len(in.AllowedEmbedOrigins) > 0 && plan != domain.PlanEnterprise {
			return apperr.Forbidden(apperr.CodePlanUpgrade, "Allowed embed domain locking requires an Enterprise plan.")
		}
		if err := r.verifyResourceOwnership(txCtx, in.UserID, in.OrgID, in.ResourceType, in.ResourceID); err != nil {
			return err
		}
		if (in.ResourceType == domain.ShareResourceEbook || in.ResourceType == domain.ShareResourceChapter) && r.flipbooks != nil {
			if fb, fErr := r.flipbooks.GetByIDOrSlug(txCtx, in.ResourceID); fErr == nil {
				if fb.PublishStatus == "draft" || fb.Visibility == "private" {
					return apperr.Validation("Publish this ebook before creating an external share link.")
				}
			}
		}

		nowUTC := time.Now().UTC()
		resetsAtUTC := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day()+1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339)

		conn := r.txm.Conn(txCtx)
		if conn == nil {
			r.mu.Lock()
			defer r.mu.Unlock()
			if plan == domain.PlanStandard {
				key := in.UserID + ":" + nowUTC.Format("2006-01-02")
				used := r.dailyQuotas[key]
				if used >= domain.StandardDailyShareLimit {
					qErr := apperr.Forbidden(apperr.CodeQuotaExceeded, fmt.Sprintf("Daily share limit (%d/day) reached on Standard plan.", domain.StandardDailyShareLimit))
					qErr.Meta = map[string]any{"limit": domain.StandardDailyShareLimit, "usedToday": used, "resetsAtUtc": resetsAtUTC}
					return qErr
				}
				r.dailyQuotas[key] = used + 1
			}
			var orgPtr *string
			if in.OrgID != "" {
				o := in.OrgID
				orgPtr = &o
			}
			var expPtr *string
			if in.ExpiresAt != nil {
				s := in.ExpiresAt.UTC().Format(time.RFC3339)
				expPtr = &s
			}
			nowStr := nowUTC.Format(time.RFC3339Nano)
			created = domain.ShareLink{
				ID:                  util.NewUUIDv4(),
				Token:               tok,
				ResourceType:        in.ResourceType,
				ResourceID:          in.ResourceID,
				CreatedBy:           in.UserID,
				OrganizationID:      orgPtr,
				Label:               label,
				AccessMode:          in.AccessMode,
				HasPasscode:         passHash != "",
				PasscodeHash:        passHash,
				AllowDownload:       in.AllowDownload,
				AllowPrint:          in.AllowPrint,
				AllowEmbed:          in.AllowEmbed,
				AllowedEmbedOrigins: in.AllowedEmbedOrigins,
				IncludeSubfolders:   in.IncludeSubfolders,
				ChapterStartPage:    in.ChapterStartPage,
				ChapterEndPage:      in.ChapterEndPage,
				AllowedEmails:       in.AllowedEmails,
				ExpiresAt:           expPtr,
				MaxViews:            in.MaxViews,
				CreatedAt:           nowStr,
				UpdatedAt:           nowStr,
			}
			r.links[tok] = created
			r.byID[created.ID] = tok
			return nil
		}

		if plan == domain.PlanStandard {
			var newCount int
			err := conn.QueryRow(txCtx, `
				INSERT INTO public.share_daily_quotas (user_id, utc_date, share_count)
				VALUES ($1, (NOW() AT TIME ZONE 'UTC')::DATE, 1)
				ON CONFLICT (user_id, utc_date) DO UPDATE
				SET share_count = public.share_daily_quotas.share_count + 1
				WHERE public.share_daily_quotas.share_count < $2
				RETURNING share_count`,
				in.UserID, domain.StandardDailyShareLimit,
			).Scan(&newCount)
			if err != nil {
				qErr := apperr.Forbidden(apperr.CodeQuotaExceeded, fmt.Sprintf("Daily share limit (%d/day) reached on Standard plan.", domain.StandardDailyShareLimit))
				qErr.Meta = map[string]any{"limit": domain.StandardDailyShareLimit, "usedToday": domain.StandardDailyShareLimit, "resetsAtUtc": resetsAtUTC}
				return qErr
			}
		}

		var flipbookID *string
		if in.ResourceType == domain.ShareResourceEbook || in.ResourceType == domain.ShareResourceChapter {
			flipbookID = &in.ResourceID
		}
		var createdAt, updatedAt time.Time
		var expAt *time.Time
		if err := conn.QueryRow(txCtx, `
			INSERT INTO public.share_links (
				flipbook_id, resource_type, resource_id, created_by, organization_id,
				token, label, access_mode, passcode_hash, allow_download, allow_print,
				allow_embed, allowed_embed_origins, include_subfolders, chapter_start_page,
				chapter_end_page, allowed_emails, expires_at, max_views
			) VALUES (
				$1::uuid, $2, $3, $4, NULLIF($5, '')::uuid,
				$6, $7, $8, NULLIF($9, ''), $10, $11,
				$12, COALESCE($13::text[], '{}'::text[]), $14, $15,
				$16, COALESCE($17::text[], '{}'::text[]), $18, $19
			)
			RETURNING id::text, created_at, updated_at, expires_at`,
			flipbookID, string(in.ResourceType), in.ResourceID, in.UserID, in.OrgID,
			tok, label, string(in.AccessMode), passHash, in.AllowDownload, in.AllowPrint,
			in.AllowEmbed, in.AllowedEmbedOrigins, in.IncludeSubfolders, in.ChapterStartPage,
			in.ChapterEndPage, in.AllowedEmails, in.ExpiresAt, in.MaxViews,
		).Scan(&created.ID, &createdAt, &updatedAt, &expAt); err != nil {
			return postgres.MapError(err, "")
		}
		for _, email := range in.AllowedEmails {
			_, _ = conn.Exec(txCtx,
				`INSERT INTO public.share_link_invites (share_link_id, email) VALUES ($1::uuid, $2) ON CONFLICT (share_link_id, email) DO NOTHING`,
				created.ID, email,
			)
		}
		created.Token = tok
		created.ResourceType = in.ResourceType
		created.ResourceID = in.ResourceID
		created.Label = label
		created.AccessMode = in.AccessMode
		created.HasPasscode = passHash != ""
		created.AllowDownload = in.AllowDownload
		created.AllowPrint = in.AllowPrint
		created.AllowEmbed = in.AllowEmbed
		created.AllowedEmbedOrigins = in.AllowedEmbedOrigins
		created.IncludeSubfolders = in.IncludeSubfolders
		created.ChapterStartPage = in.ChapterStartPage
		created.ChapterEndPage = in.ChapterEndPage
		created.AllowedEmails = in.AllowedEmails
		created.MaxViews = in.MaxViews
		created.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		created.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
		if expAt != nil {
			s := expAt.UTC().Format(time.RFC3339)
			created.ExpiresAt = &s
		}
		return nil
	})
	if err == nil {
		r.notifyShareMutation(in.UserID)
	}
	return created, err
}

// ListForResource returns active share links for a resource owned by caller.
func (r *SharingRepo) ListForResource(ctx context.Context, userID, orgID string, rType domain.ShareResourceType, rID string) ([]domain.ShareLink, error) {
	links, _, err := r.listResourceInternal(ctx, userID, orgID, rType, rID, false)
	return links, err
}

// ListForResourceWithQuota returns active share links and the caller's daily share quota
// concurrently in a single parallel DB round-trip when not inside a transaction.
func (r *SharingRepo) ListForResourceWithQuota(ctx context.Context, userID, orgID string, rType domain.ShareResourceType, rID string) ([]domain.ShareLink, domain.ShareQuotaInfo, error) {
	return r.listResourceInternal(ctx, userID, orgID, rType, rID, true)
}

func (r *SharingRepo) listResourceInternal(ctx context.Context, userID, orgID string, rType domain.ShareResourceType, rID string, includeQuota bool) ([]domain.ShareLink, domain.ShareQuotaInfo, error) {
	t0 := time.Now()
	defer func() { logger.RecordStage(ctx, "shares_list_db", time.Since(t0)) }()

	if !rType.IsValid() || strings.TrimSpace(rID) == "" {
		return nil, domain.ShareQuotaInfo{}, apperr.Validation("Valid resourceType and resourceId are required.")
	}

	conn := r.txm.Conn(ctx)
	if conn == nil {
		_, _, isSuspended, err := r.resolvePlanAndRole(ctx, userID, orgID)
		if err != nil {
			return nil, domain.ShareQuotaInfo{}, err
		}
		if isSuspended {
			return nil, domain.ShareQuotaInfo{}, apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
		}
		if err := r.verifyResourceOwnership(ctx, userID, orgID, rType, rID); err != nil {
			return nil, domain.ShareQuotaInfo{}, err
		}
		r.mu.RLock()
		out := make([]domain.ShareLink, 0)
		for _, l := range r.links {
			if l.ResourceType == rType && l.ResourceID == rID && l.RevokedAt == nil {
				out = append(out, l)
			}
		}
		r.mu.RUnlock()
		var quota domain.ShareQuotaInfo
		if includeQuota {
			quota = r.QuotaInfo(ctx, userID, orgID)
		}
		return out, quota, nil
	}

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	var (
		plan        domain.Plan
		isSuspended bool
		planErr     error
		ownErr      error
		links       []domain.ShareLink
		linksErr    error
		usedToday   int
	)

	fetchLinks := func(cCtx context.Context) error {
		links, linksErr = r.fetchLinksPg(cCtx, rType, rID)
		return nil
	}

	if r.txm.InTx(ctx) {
		plan, _, isSuspended, planErr = r.resolvePlanAndRole(qCtx, userID, orgID)
		ownErr = r.verifyResourceOwnership(qCtx, userID, orgID, rType, rID)
		_ = fetchLinks(qCtx)
		if includeQuota {
			usedToday = r.SharesUsedToday(qCtx, userID)
		}
	} else {
		g, gCtx := errgroup.WithContext(qCtx)
		g.Go(func() error {
			plan, _, isSuspended, planErr = r.resolvePlanAndRole(gCtx, userID, orgID)
			return nil
		})
		g.Go(func() error {
			ownErr = r.verifyResourceOwnership(gCtx, userID, orgID, rType, rID)
			return nil
		})
		g.Go(func() error { return fetchLinks(gCtx) })
		if includeQuota {
			g.Go(func() error {
				usedToday = r.SharesUsedToday(gCtx, userID)
				return nil
			})
		}
		_ = g.Wait()
	}

	if planErr != nil {
		return nil, domain.ShareQuotaInfo{}, planErr
	}
	if isSuspended {
		return nil, domain.ShareQuotaInfo{}, apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}
	if ownErr != nil {
		return nil, domain.ShareQuotaInfo{}, ownErr
	}
	if linksErr != nil {
		return nil, domain.ShareQuotaInfo{}, linksErr
	}

	var quota domain.ShareQuotaInfo
	if includeQuota {
		quota = buildShareQuotaInfo(plan, usedToday)
	}
	return links, quota, nil
}

func (r *SharingRepo) fetchLinksPg(ctx context.Context, rType domain.ShareResourceType, rID string) ([]domain.ShareLink, error) {
	conn := r.txm.Conn(ctx)
	rows, err := conn.Query(ctx, `
		SELECT id::text, token, resource_type, resource_id, organization_id::text, label,
		       access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> ''),
		       allow_download, allow_print, COALESCE(allow_embed, false),
		       COALESCE(allowed_embed_origins, '{}'::text[]), include_subfolders,
		       chapter_start_page, chapter_end_page, COALESCE(allowed_emails, '{}'::text[]),
		       expires_at, max_views, view_count, last_accessed_at, created_at, updated_at
		FROM public.share_links
		WHERE resource_type = $1 AND resource_id = $2 AND revoked_at IS NULL
		ORDER BY created_at DESC`,
		string(rType), rID,
	)
	if err != nil {
		return nil, postgres.MapError(err, "")
	}
	defer rows.Close()

	out := make([]domain.ShareLink, 0)
	for rows.Next() {
		var l domain.ShareLink
		var rTypeStr, modeStr string
		var expAt, lastAt *time.Time
		var createdAt, updatedAt time.Time
		if err := rows.Scan(
			&l.ID, &l.Token, &rTypeStr, &l.ResourceID, &l.OrganizationID, &l.Label,
			&modeStr, &l.HasPasscode, &l.AllowDownload, &l.AllowPrint, &l.AllowEmbed,
			&l.AllowedEmbedOrigins, &l.IncludeSubfolders, &l.ChapterStartPage,
			&l.ChapterEndPage, &l.AllowedEmails, &expAt, &l.MaxViews, &l.ViewCount,
			&lastAt, &createdAt, &updatedAt,
		); err != nil {
			return nil, postgres.MapError(err, "")
		}
		l.ResourceType = domain.ShareResourceType(rTypeStr)
		l.AccessMode = domain.ShareAccessMode(modeStr)
		l.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		l.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
		if expAt != nil {
			s := expAt.UTC().Format(time.RFC3339)
			l.ExpiresAt = &s
		}
		if lastAt != nil {
			s := lastAt.UTC().Format(time.RFC3339)
			l.LastAccessedAt = &s
		}
		out = append(out, l)
	}
	return out, postgres.MapError(rows.Err(), "")
}

// Update modifies an existing active share link's settings without consuming daily share quota.
func (r *SharingRepo) Update(ctx context.Context, userID, orgID, linkID string, in UpdateShareInput) (domain.ShareLink, error) {
	plan, role, isSuspended, err := r.resolvePlanAndRole(ctx, userID, orgID)
	if err != nil {
		return domain.ShareLink{}, err
	}
	if isSuspended {
		return domain.ShareLink{}, apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}
	if role == domain.RoleViewer {
		return domain.ShareLink{}, apperr.Forbidden(apperr.CodeForbidden, "Viewers do not have permission to update share links.")
	}
	if in.AccessMode != nil {
		if !in.AccessMode.IsValid() {
			return domain.ShareLink{}, apperr.Validation("Invalid accessMode.")
		}
		if *in.AccessMode == domain.ShareAccessOrgOnly && plan != domain.PlanEnterprise {
			return domain.ShareLink{}, apperr.Forbidden(apperr.CodePlanUpgrade, "Organization-only sharing requires an Enterprise plan.")
		}
	}
	var newPassHash *string
	if in.Passcode != nil {
		if *in.Passcode != "" && len(*in.Passcode) < 6 {
			return domain.ShareLink{}, apperr.Validation("Passcode must be at least 6 characters.")
		}
		if *in.Passcode == "" {
			empty := ""
			newPassHash = &empty
		} else {
			h, hErr := util.HashPasscode(*in.Passcode)
			if hErr != nil {
				return domain.ShareLink{}, apperr.Internal("Failed to hash passcode.", hErr)
			}
			newPassHash = &h
		}
	}

	if in.HasAllowedEmbedOrigins {
		in.AllowedEmbedOrigins = normalizeOriginList(in.AllowedEmbedOrigins)
		if len(in.AllowedEmbedOrigins) > 0 && plan != domain.PlanEnterprise {
			return domain.ShareLink{}, apperr.Forbidden(apperr.CodePlanUpgrade, "Allowed embed domain locking requires an Enterprise plan.")
		}
	}
	if in.HasAllowedEmails {
		in.AllowedEmails = normalizeEmailList(in.AllowedEmails)
	}

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		tok, ok := r.byID[linkID]
		if !ok {
			return domain.ShareLink{}, apperr.NotFound("Share link not found.")
		}
		l := r.links[tok]
		if l.RevokedAt != nil {
			return domain.ShareLink{}, apperr.New(410, apperr.CodeNotFound, "Share link has been revoked.")
		}
		if l.CreatedBy != userID {
			return domain.ShareLink{}, apperr.Forbidden(apperr.CodeForbidden, "You do not own this share link.")
		}
		if in.Label != nil && strings.TrimSpace(*in.Label) != "" {
			l.Label = strings.TrimSpace(*in.Label)
		}
		if in.AccessMode != nil {
			l.AccessMode = *in.AccessMode
		}
		if newPassHash != nil {
			l.PasscodeHash = *newPassHash
			l.HasPasscode = *newPassHash != ""
		}
		if in.AllowDownload != nil {
			l.AllowDownload = *in.AllowDownload
		}
		if in.AllowPrint != nil {
			l.AllowPrint = *in.AllowPrint
		}
		if in.AllowEmbed != nil {
			l.AllowEmbed = *in.AllowEmbed
		}
		if in.HasAllowedEmbedOrigins {
			l.AllowedEmbedOrigins = in.AllowedEmbedOrigins
		}
		if in.HasAllowedEmails {
			l.AllowedEmails = in.AllowedEmails
		}
		if in.IncludeSubfolders != nil {
			l.IncludeSubfolders = *in.IncludeSubfolders
		}
		if in.ClearExpiresAt {
			l.ExpiresAt = nil
		} else if in.ExpiresAt != nil {
			s := in.ExpiresAt.UTC().Format(time.RFC3339)
			l.ExpiresAt = &s
		}
		if in.ClearMaxViews {
			l.MaxViews = nil
		} else if in.MaxViews != nil {
			l.MaxViews = in.MaxViews
		}
		l.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
		r.links[tok] = l
		return l, nil
	}

	var curLabel, curMode, curPassHash string
	var curDL, curPrint, curEmbed, curSub bool
	var curEmails, curOrigins []string
	var curExp *time.Time
	var curMaxViews *int
	if err := conn.QueryRow(ctx, `
		SELECT label, access_mode, COALESCE(passcode_hash, ''), allow_download, allow_print,
		       COALESCE(allow_embed, false), COALESCE(allowed_embed_origins, '{}'::text[]),
		       include_subfolders, COALESCE(allowed_emails, '{}'::text[]), expires_at, max_views
		FROM public.share_links
		WHERE id = $1::uuid AND revoked_at IS NULL AND (
			created_by = $2
			OR ($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
		)`, linkID, userID, orgID,
	).Scan(&curLabel, &curMode, &curPassHash, &curDL, &curPrint, &curEmbed, &curOrigins, &curSub, &curEmails, &curExp, &curMaxViews); err != nil {
		return domain.ShareLink{}, postgres.MapError(err, "Share link not found.")
	}

	if in.Label != nil && strings.TrimSpace(*in.Label) != "" {
		curLabel = strings.TrimSpace(*in.Label)
	}
	if in.AccessMode != nil {
		curMode = string(*in.AccessMode)
	}
	if newPassHash != nil {
		curPassHash = *newPassHash
	}
	if in.AllowDownload != nil {
		curDL = *in.AllowDownload
	}
	if in.AllowPrint != nil {
		curPrint = *in.AllowPrint
	}
	if in.AllowEmbed != nil {
		curEmbed = *in.AllowEmbed
	}
	if in.HasAllowedEmbedOrigins {
		curOrigins = in.AllowedEmbedOrigins
	}
	if in.HasAllowedEmails {
		curEmails = in.AllowedEmails
	}
	if in.IncludeSubfolders != nil {
		curSub = *in.IncludeSubfolders
	}
	if in.ClearExpiresAt {
		curExp = nil
	} else if in.ExpiresAt != nil {
		curExp = in.ExpiresAt
	}
	if in.ClearMaxViews {
		curMaxViews = nil
	} else if in.MaxViews != nil {
		curMaxViews = in.MaxViews
	}

	var updated domain.ShareLink
	var rTypeStr, modeStr string
	var createdAt, updatedAt time.Time
	var expAt *time.Time
	if err := conn.QueryRow(ctx, `
		UPDATE public.share_links
		SET label = $2, access_mode = $3, passcode_hash = NULLIF($4, ''), allow_download = $5,
		    allow_print = $6, allow_embed = $7, allowed_embed_origins = $8, include_subfolders = $9,
		    allowed_emails = $10, expires_at = $11, max_views = $12, updated_at = now()
		WHERE id = $1::uuid
		RETURNING id::text, token, resource_type, resource_id, organization_id::text, label,
		          access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> ''),
		          allow_download, allow_print, allow_embed, COALESCE(allowed_embed_origins, '{}'::text[]),
		          include_subfolders, chapter_start_page, chapter_end_page,
		          COALESCE(allowed_emails, '{}'::text[]), expires_at, max_views, view_count, created_at, updated_at`,
		linkID, curLabel, curMode, curPassHash, curDL, curPrint, curEmbed, curOrigins, curSub, curEmails, curExp, curMaxViews,
	).Scan(
		&updated.ID, &updated.Token, &rTypeStr, &updated.ResourceID, &updated.OrganizationID,
		&updated.Label, &modeStr, &updated.HasPasscode, &updated.AllowDownload, &updated.AllowPrint,
		&updated.AllowEmbed, &updated.AllowedEmbedOrigins, &updated.IncludeSubfolders,
		&updated.ChapterStartPage, &updated.ChapterEndPage, &updated.AllowedEmails,
		&expAt, &updated.MaxViews, &updated.ViewCount, &createdAt, &updatedAt,
	); err != nil {
		return domain.ShareLink{}, postgres.MapError(err, "")
	}
	if in.HasAllowedEmails {
		_, _ = conn.Exec(ctx, `DELETE FROM public.share_link_invites WHERE share_link_id = $1::uuid`, linkID)
		for _, em := range curEmails {
			_, _ = conn.Exec(ctx, `INSERT INTO public.share_link_invites (share_link_id, email) VALUES ($1::uuid, $2) ON CONFLICT DO NOTHING`, linkID, em)
		}
	}
	updated.ResourceType = domain.ShareResourceType(rTypeStr)
	updated.AccessMode = domain.ShareAccessMode(modeStr)
	updated.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	updated.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
	if expAt != nil {
		s := expAt.UTC().Format(time.RFC3339)
		updated.ExpiresAt = &s
	}
	return updated, nil
}

// Rotate replaces an active share link's opaque token with a fresh 256-bit token without burning quota.
func (r *SharingRepo) Rotate(ctx context.Context, userID, orgID, linkID string) (domain.ShareLink, error) {
	_, role, isSuspended, err := r.resolvePlanAndRole(ctx, userID, orgID)
	if err != nil {
		return domain.ShareLink{}, err
	}
	if isSuspended {
		return domain.ShareLink{}, apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}
	if role == domain.RoleViewer {
		return domain.ShareLink{}, apperr.Forbidden(apperr.CodeForbidden, "Viewers do not have permission to rotate share links.")
	}
	newTok, err := mintShareToken()
	if err != nil {
		return domain.ShareLink{}, apperr.Internal("Failed to rotate token.", err)
	}

	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		oldTok, ok := r.byID[linkID]
		if !ok {
			return domain.ShareLink{}, apperr.NotFound("Share link not found.")
		}
		l := r.links[oldTok]
		if l.RevokedAt != nil {
			return domain.ShareLink{}, apperr.New(410, apperr.CodeNotFound, "Share link has been revoked.")
		}
		if l.CreatedBy != userID {
			return domain.ShareLink{}, apperr.Forbidden(apperr.CodeForbidden, "You do not own this share link.")
		}
		delete(r.links, oldTok)
		l.Token = newTok
		l.UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
		r.links[newTok] = l
		r.byID[linkID] = newTok
		return l, nil
	}

	var updated domain.ShareLink
	var rTypeStr, modeStr string
	var createdAt, updatedAt time.Time
	var expAt *time.Time
	if err := conn.QueryRow(ctx, `
		UPDATE public.share_links
		SET token = $2, updated_at = now()
		WHERE id = $1::uuid AND revoked_at IS NULL AND (
			created_by = $3
			OR ($4 <> '' AND organization_id = NULLIF($4, '')::uuid)
		)
		RETURNING id::text, token, resource_type, resource_id, organization_id::text, label,
		          access_mode, (passcode_hash IS NOT NULL AND passcode_hash <> ''),
		          allow_download, allow_print, COALESCE(allow_embed, false),
		          COALESCE(allowed_embed_origins, '{}'::text[]), include_subfolders,
		          chapter_start_page, chapter_end_page, COALESCE(allowed_emails, '{}'::text[]),
		          expires_at, max_views, view_count, created_at, updated_at`,
		linkID, newTok, userID, orgID,
	).Scan(
		&updated.ID, &updated.Token, &rTypeStr, &updated.ResourceID, &updated.OrganizationID,
		&updated.Label, &modeStr, &updated.HasPasscode, &updated.AllowDownload, &updated.AllowPrint,
		&updated.AllowEmbed, &updated.AllowedEmbedOrigins, &updated.IncludeSubfolders,
		&updated.ChapterStartPage, &updated.ChapterEndPage, &updated.AllowedEmails,
		&expAt, &updated.MaxViews, &updated.ViewCount, &createdAt, &updatedAt,
	); err != nil {
		return domain.ShareLink{}, postgres.MapError(err, "Share link not found.")
	}
	updated.ResourceType = domain.ShareResourceType(rTypeStr)
	updated.AccessMode = domain.ShareAccessMode(modeStr)
	updated.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
	updated.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
	if expAt != nil {
		s := expAt.UTC().Format(time.RFC3339)
		updated.ExpiresAt = &s
	}
	return updated, nil
}

// Revoke marks an active share link as revoked after ownership and RBAC verification.
func (r *SharingRepo) Revoke(ctx context.Context, userID, orgID, linkID string) error {
	_, role, isSuspended, err := r.resolvePlanAndRole(ctx, userID, orgID)
	if err != nil {
		return err
	}
	if isSuspended {
		return apperr.Forbidden(apperr.CodeAccountSuspended, "Account is suspended.")
	}
	if role == domain.RoleViewer {
		return apperr.Forbidden(apperr.CodeForbidden, "Viewers do not have permission to revoke share links.")
	}
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		tok, ok := r.byID[linkID]
		if !ok {
			return apperr.NotFound("Share link not found.")
		}
		l := r.links[tok]
		if l.CreatedBy != userID {
			return apperr.Forbidden(apperr.CodeForbidden, "You do not own this share link.")
		}
		now := time.Now().UTC().Format(time.RFC3339Nano)
		l.RevokedAt = &now
		r.links[tok] = l
		return nil
	}

	tag, err := conn.Exec(ctx, `
		UPDATE public.share_links
		SET revoked_at = now(), updated_at = now()
		WHERE id = $1::uuid AND revoked_at IS NULL AND (
			created_by = $2
			OR ($3 <> '' AND organization_id = NULLIF($3, '')::uuid)
		)`, linkID, userID, orgID,
	)
	if err != nil {
		return postgres.MapError(err, "")
	}
	if tag.RowsAffected() == 0 {
		return apperr.NotFound("Share link not found.")
	}
	return nil
}

// SharesUsedToday returns the user's current UTC day share count.
func (r *SharingRepo) SharesUsedToday(ctx context.Context, userID string) int {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		return r.dailyQuotas[userID+":"+time.Now().UTC().Format("2006-01-02")]
	}
	var count int
	_ = conn.QueryRow(ctx,
		`SELECT COALESCE(share_count, 0) FROM public.share_daily_quotas WHERE user_id = $1 AND utc_date = (NOW() AT TIME ZONE 'UTC')::DATE`,
		userID,
	).Scan(&count)
	return count
}

// Resolve fetches a share link and its sanitized public payload (ebook, chapter, or collection with recursive CTE).
func (r *SharingRepo) Resolve(ctx context.Context, token, callerUserID, callerEmail string, passcodeVerified bool) (domain.ShareResolution, error) {
	var link domain.ShareLink
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		l, ok := r.links[token]
		r.mu.RUnlock()
		if !ok {
			return domain.ShareResolution{}, apperr.NotFound("Share link not found.")
		}
		link = l
	} else {
		var rTypeStr, modeStr string
		var expAt, revAt *time.Time
		var createdAt, updatedAt time.Time
		err := conn.QueryRow(ctx, `
			SELECT id::text, token, resource_type, resource_id, organization_id::text, label,
			       access_mode, COALESCE(passcode_hash, ''), allow_download, allow_print,
			       COALESCE(allow_embed, false), COALESCE(allowed_embed_origins, '{}'::text[]),
			       include_subfolders, chapter_start_page, chapter_end_page,
			       COALESCE(allowed_emails, '{}'::text[]), expires_at, max_views,
			       view_count, revoked_at, created_at, updated_at
			FROM public.share_links WHERE token = $1 LIMIT 1`, token,
		).Scan(
			&link.ID, &link.Token, &rTypeStr, &link.ResourceID, &link.OrganizationID, &link.Label,
			&modeStr, &link.PasscodeHash, &link.AllowDownload, &link.AllowPrint,
			&link.AllowEmbed, &link.AllowedEmbedOrigins,
			&link.IncludeSubfolders, &link.ChapterStartPage, &link.ChapterEndPage,
			&link.AllowedEmails, &expAt, &link.MaxViews,
			&link.ViewCount, &revAt, &createdAt, &updatedAt,
		)
		if err != nil {
			return domain.ShareResolution{}, postgres.MapError(err, "Share link not found.")
		}
		link.ResourceType = domain.ShareResourceType(rTypeStr)
		link.AccessMode = domain.ShareAccessMode(modeStr)
		link.HasPasscode = link.PasscodeHash != ""
		link.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		link.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
		if expAt != nil {
			s := expAt.UTC().Format(time.RFC3339)
			link.ExpiresAt = &s
		}
		if revAt != nil {
			s := revAt.UTC().Format(time.RFC3339)
			link.RevokedAt = &s
		}
	}

	if link.RevokedAt != nil {
		return domain.ShareResolution{}, apperr.New(410, "LINK_EXPIRED", "Share link has been revoked.")
	}
	if link.ExpiresAt != nil {
		if exp, err := time.Parse(time.RFC3339, *link.ExpiresAt); err == nil && time.Now().UTC().After(exp) {
			return domain.ShareResolution{}, apperr.New(410, "LINK_EXPIRED", "Share link has expired.")
		}
	}
	if link.MaxViews != nil && link.ViewCount >= *link.MaxViews {
		return domain.ShareResolution{}, apperr.New(410, "LINK_EXPIRED", "Share link view limit reached.")
	}

	if link.AccessMode == domain.ShareAccessOrgOnly {
		if callerUserID == "" {
			return domain.ShareResolution{}, apperr.New(401, "AUTH_REQUIRED", "Sign in with an organization account to view this link.")
		}
		if link.OrganizationID == nil {
			return domain.ShareResolution{}, apperr.Forbidden(apperr.CodeForbiddenWorkspace, "You are not an active member of this organization.")
		}
		if conn != nil {
			var isMember bool
			_ = conn.QueryRow(ctx,
				`SELECT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id = $1::uuid AND user_id = $2 AND status = 'active')`,
				*link.OrganizationID, callerUserID,
			).Scan(&isMember)
			if !isMember {
				return domain.ShareResolution{}, apperr.Forbidden(apperr.CodeForbiddenWorkspace, "You are not an active member of this organization.")
			}
		}
	}

	if link.AccessMode == domain.ShareAccessInviteOnly {
		if callerEmail == "" {
			return domain.ShareResolution{}, apperr.New(401, "AUTH_REQUIRED", "Sign in with an invited email to view this link.")
		}
		allowed := false
		for _, e := range link.AllowedEmails {
			if strings.EqualFold(strings.TrimSpace(e), strings.TrimSpace(callerEmail)) {
				allowed = true
				break
			}
		}
		if !allowed {
			return domain.ShareResolution{}, apperr.Forbidden(apperr.CodeForbidden, "Your email is not on the invite list for this link.")
		}
	}

	if link.HasPasscode && !passcodeVerified {
		return domain.ShareResolution{
			ResourceType:     link.ResourceType,
			RequiresPasscode: true,
			ShareLink:        link,
		}, nil
	}

	// Atomically increment view_count
	if conn == nil {
		r.mu.Lock()
		if cur, ok := r.links[token]; ok {
			if cur.MaxViews != nil && cur.ViewCount >= *cur.MaxViews {
				r.mu.Unlock()
				return domain.ShareResolution{}, apperr.New(410, apperr.CodeNotFound, "Share link view limit reached.")
			}
			cur.ViewCount++
			r.links[token] = cur
			link.ViewCount = cur.ViewCount
		}
		r.mu.Unlock()
	} else {
		var newViews int
		if err := conn.QueryRow(ctx, `
			UPDATE public.share_links
			SET view_count = view_count + 1, last_accessed_at = now()
			WHERE id = $1::uuid AND (max_views IS NULL OR view_count < max_views)
			RETURNING view_count`, link.ID,
		).Scan(&newViews); err != nil {
			return domain.ShareResolution{}, apperr.New(410, "LINK_EXPIRED", "Share link view limit reached.")
		}
		link.ViewCount = newViews
	}

	res := domain.ShareResolution{
		ResourceType: link.ResourceType,
		ShareLink:    link,
	}

	switch link.ResourceType {
	case domain.ShareResourceEbook, domain.ShareResourceChapter:
		fb, err := r.flipbooks.GetByIDOrSlug(ctx, link.ResourceID)
		if err != nil || fb.PublishStatus == "draft" || fb.Visibility == "private" {
			return domain.ShareResolution{}, apperr.NotFound("Shared ebook is unavailable.")
		}
		if link.ResourceType == domain.ShareResourceChapter && link.ChapterStartPage != nil && link.ChapterEndPage != nil {
			startIdx := max(0, *link.ChapterStartPage-1)
			endIdx := min(len(fb.Pages), *link.ChapterEndPage)
			if startIdx < endIdx {
				fb.Pages = fb.Pages[startIdx:endIdx]
			} else {
				fb.Pages = []any{}
			}
		}
		sanitized := sanitizePublicBook(fb, link.AllowDownload, link.AllowPrint)
		res.Flipbook = &sanitized
	case domain.ShareResourceCollection:
		books, col, err := r.resolveCollectionBooks(ctx, link.ResourceID, link.IncludeSubfolders, link.AllowDownload, link.AllowPrint)
		if err != nil {
			return domain.ShareResolution{}, err
		}
		res.Collection = &col
		res.Books = books
	}

	return res, nil
}

func (r *SharingRepo) resolveCollectionBooks(ctx context.Context, colID string, includeSubfolders, allowDownload, allowPrint bool) ([]domain.Flipbook, domain.Collection, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		col := domain.Collection{ID: colID, Name: "Shared Collection", Color: "blue"}
		if r.collections != nil {
			r.collections.mu.RLock()
			if c, ok := r.collections.collections[colID]; ok {
				col = c
			}
			r.collections.mu.RUnlock()
		}
		col.UserID = ""
		return []domain.Flipbook{}, col, nil
	}

	var col domain.Collection
	if err := conn.QueryRow(ctx,
		`SELECT id::text, name, color FROM public.collections WHERE id = $1::uuid LIMIT 1`, colID,
	).Scan(&col.ID, &col.Name, &col.Color); err != nil {
		return nil, domain.Collection{}, apperr.NotFound("Shared folder not found.")
	}

	rows, err := conn.Query(ctx, `
		WITH RECURSIVE folder_scope AS (
			SELECT id, 1 AS depth FROM public.collections WHERE id = $1::uuid
			UNION ALL
			SELECT c.id, fs.depth + 1
			FROM public.collections c
			JOIN folder_scope fs ON c.parent_id = fs.id
			WHERE $2::boolean = true AND fs.depth < 3
		)
		SELECT f.id::text, COALESCE(f.slug,''), f.title, COALESCE(f.subtitle,''),
		       COALESCE(f.description,''), f.thumbnail_url, f.manifest_url,
		       COALESCE(f.visibility,'public'), COALESCE(f.publish_status,'published'),
		       COALESCE(f.views_count, f.views, 0), f.created_at, f.updated_at
		FROM public.flipbooks f
		JOIN folder_scope fs ON f.collection_id = fs.id
		WHERE f.deleted_at IS NULL
		  AND COALESCE(f.publish_status, 'published') <> 'draft'
		  AND COALESCE(f.visibility, 'public') <> 'private'
		ORDER BY f.created_at DESC`,
		colID, includeSubfolders,
	)
	if err != nil {
		return nil, domain.Collection{}, postgres.MapError(err, "")
	}
	defer rows.Close()

	books := make([]domain.Flipbook, 0)
	for rows.Next() {
		var fb domain.Flipbook
		var createdAt, updatedAt time.Time
		if err := rows.Scan(
			&fb.ID, &fb.Slug, &fb.Title, &fb.Subtitle, &fb.Description,
			&fb.ThumbnailURL, &fb.ManifestURL, &fb.Visibility, &fb.PublishStatus,
			&fb.ViewsCount, &createdAt, &updatedAt,
		); err != nil {
			return nil, domain.Collection{}, postgres.MapError(err, "")
		}
		fb.Views = fb.ViewsCount
		fb.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		fb.UpdatedAt = updatedAt.UTC().Format(time.RFC3339Nano)
		EnsureFlipbookSettingsDefaults(&fb)
		books = append(books, sanitizePublicBook(fb, allowDownload, allowPrint))
	}
	return books, col, postgres.MapError(rows.Err(), "")
}

func buildShareQuotaInfo(plan domain.Plan, used int) domain.ShareQuotaInfo {
	nowUTC := time.Now().UTC()
	resetsAt := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day()+1, 0, 0, 0, 0, time.UTC).Format(time.RFC3339)
	var limit *int
	if plan == domain.PlanStandard {
		l := domain.StandardDailyShareLimit
		limit = &l
	} else if plan == domain.PlanFree {
		z := 0
		limit = &z
	}
	return domain.ShareQuotaInfo{
		UsedToday:   used,
		DailyLimit:  limit,
		ResetsAtUtc: resetsAt,
	}
}

// QuotaInfo returns the caller's daily share usage, plan limit, and UTC reset timestamp.
func (r *SharingRepo) QuotaInfo(ctx context.Context, userID, orgID string) domain.ShareQuotaInfo {
	conn := r.txm.Conn(ctx)
	if conn == nil || r.txm.InTx(ctx) {
		used := r.SharesUsedToday(ctx, userID)
		plan, _, _, err := r.resolvePlanAndRole(ctx, userID, orgID)
		if err != nil {
			return buildShareQuotaInfo(domain.PlanFree, used)
		}
		return buildShareQuotaInfo(plan, used)
	}
	var used int
	plan := domain.PlanFree
	g, gCtx := errgroup.WithContext(ctx)
	g.Go(func() error {
		used = r.SharesUsedToday(gCtx, userID)
		return nil
	})
	g.Go(func() error {
		if p, _, _, err := r.resolvePlanAndRole(gCtx, userID, orgID); err == nil {
			plan = p
		}
		return nil
	})
	_ = g.Wait()
	return buildShareQuotaInfo(plan, used)
}

// Unlock verifies a share link passcode using constant-time comparison.
func (r *SharingRepo) Unlock(ctx context.Context, token, passcode string) (domain.ShareLink, error) {
	conn := r.txm.Conn(ctx)
	var link domain.ShareLink
	if conn == nil {
		r.mu.RLock()
		l, ok := r.links[token]
		r.mu.RUnlock()
		if !ok || l.RevokedAt != nil {
			return domain.ShareLink{}, apperr.NotFound("Share link not found.")
		}
		link = l
	} else {
		var rTypeStr string
		err := conn.QueryRow(ctx, `
			SELECT id::text, token, resource_type, resource_id, COALESCE(passcode_hash, '')
			FROM public.share_links
			WHERE token = $1 AND revoked_at IS NULL LIMIT 1`, token,
		).Scan(&link.ID, &link.Token, &rTypeStr, &link.ResourceID, &link.PasscodeHash)
		if err != nil {
			return domain.ShareLink{}, postgres.MapError(err, "Share link not found.")
		}
		link.ResourceType = domain.ShareResourceType(rTypeStr)
	}
	if link.PasscodeHash == "" || !util.VerifyPasscode(passcode, link.PasscodeHash) {
		return domain.ShareLink{}, apperr.New(401, "INVALID_PASSCODE", "Incorrect passcode.")
	}
	return link, nil
}

// AddInvite appends an email address to an active share link's invite list (quota-free).
func (r *SharingRepo) AddInvite(ctx context.Context, userID, orgID, linkID, email string) (domain.ShareLink, error) {
	clean := strings.ToLower(strings.TrimSpace(email))
	if clean == "" || !strings.Contains(clean, "@") {
		return domain.ShareLink{}, apperr.Validation("Valid email address is required.")
	}
	existing, err := r.listLinkByID(ctx, userID, orgID, linkID)
	if err != nil {
		return domain.ShareLink{}, err
	}
	next := append(append([]string(nil), existing.AllowedEmails...), clean)
	return r.Update(ctx, userID, orgID, linkID, UpdateShareInput{
		AllowedEmails:    next,
		HasAllowedEmails: true,
	})
}

// RemoveInvite removes an email address from an active share link's invite list (quota-free).
func (r *SharingRepo) RemoveInvite(ctx context.Context, userID, orgID, linkID, email string) (domain.ShareLink, error) {
	clean := strings.ToLower(strings.TrimSpace(email))
	existing, err := r.listLinkByID(ctx, userID, orgID, linkID)
	if err != nil {
		return domain.ShareLink{}, err
	}
	filtered := make([]string, 0, len(existing.AllowedEmails))
	for _, e := range existing.AllowedEmails {
		if !strings.EqualFold(strings.TrimSpace(e), clean) {
			filtered = append(filtered, e)
		}
	}
	return r.Update(ctx, userID, orgID, linkID, UpdateShareInput{
		AllowedEmails:    filtered,
		HasAllowedEmails: true,
	})
}

func (r *SharingRepo) listLinkByID(ctx context.Context, userID, orgID, linkID string) (domain.ShareLink, error) {
	conn := r.txm.Conn(ctx)
	if conn == nil {
		r.mu.RLock()
		defer r.mu.RUnlock()
		tok, ok := r.byID[linkID]
		if !ok {
			return domain.ShareLink{}, apperr.NotFound("Share link not found.")
		}
		l := r.links[tok]
		if l.CreatedBy != userID {
			return domain.ShareLink{}, apperr.Forbidden(apperr.CodeForbidden, "You do not own this share link.")
		}
		return l, nil
	}
	var l domain.ShareLink
	err := conn.QueryRow(ctx, `
		SELECT id::text, COALESCE(allowed_emails, '{}'::text[])
		FROM public.share_links
		WHERE id = $1::uuid AND revoked_at IS NULL AND (
			created_by = $2
			OR ($3 <> '' AND organization_id = NULLIF($3, '')::uuid AND EXISTS (
				SELECT 1 FROM public.workspace_members m
				WHERE m.workspace_id = NULLIF($3, '')::uuid AND m.user_id = $2 AND m.status = 'active'
			))
		)`, linkID, userID, orgID,
	).Scan(&l.ID, &l.AllowedEmails)
	if err != nil {
		return domain.ShareLink{}, postgres.MapError(err, "Share link not found.")
	}
	return l, nil
}
