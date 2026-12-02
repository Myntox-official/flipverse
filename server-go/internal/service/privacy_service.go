package service

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
)

// PrivacyService generates bounded async data export bundles with signed downloads.
type PrivacyService struct {
	exports   *repository.PrivacyExportRepo
	users     *repository.UserRepo
	ws        *repository.WorkspaceRepo
	flipbooks *repository.FlipbookRepo
	r2        *r2.Client
	log       *slog.Logger
	wg        sync.WaitGroup
	sem       chan struct{}
}

// NewPrivacyService constructs a PrivacyService.
func NewPrivacyService(
	exports *repository.PrivacyExportRepo,
	users *repository.UserRepo,
	ws *repository.WorkspaceRepo,
	flipbooks *repository.FlipbookRepo,
	r2Client *r2.Client,
	log *slog.Logger,
) *PrivacyService {
	return &PrivacyService{
		exports:   exports,
		users:     users,
		ws:        ws,
		flipbooks: flipbooks,
		r2:        r2Client,
		log:       log,
		sem:       make(chan struct{}, 4),
	}
}

// PrivacyExportView is the safe external representation returned to API clients.
type PrivacyExportView struct {
	repository.PrivacyExport
	DownloadURL string `json:"downloadUrl,omitempty"`
}

// RequestExport enqueues an async data export job and executes it in a bounded background goroutine.
func (s *PrivacyService) RequestExport(ctx context.Context, id domain.AuthIdentity) (PrivacyExportView, error) {
	rec, err := s.exports.Create(ctx, id.ClerkUserID, nil)
	if err != nil {
		return PrivacyExportView{}, err
	}

	// Track in WaitGroup and bound concurrency via semaphore so shutdown drains cleanly without unbounded goroutines.
	s.wg.Add(1)
	go func(job repository.PrivacyExport, actor domain.AuthIdentity) {
		defer s.wg.Done()
		s.sem <- struct{}{}
		defer func() { <-s.sem }()
		jobCtx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		s.buildExport(jobCtx, job, actor)
	}(rec, id)

	return PrivacyExportView{PrivacyExport: rec}, nil
}

// Wait blocks until all in-flight privacy export tasks finish (bounded by caller during shutdown).
func (s *PrivacyService) Wait() {
	s.wg.Wait()
}

func (s *PrivacyService) buildExport(ctx context.Context, job repository.PrivacyExport, actor domain.AuthIdentity) {
	profile, _ := s.users.GetByID(ctx, actor.ClerkUserID)
	workspaces, _ := s.ws.ListForUser(ctx, actor.ClerkUserID)
	books, _, _ := s.flipbooks.List(ctx, repository.FlipbookListOptions{
		UserID: actor.ClerkUserID,
		Mine:   true,
	})

	bundle := map[string]any{
		"exportedAt":   time.Now().UTC().Format(time.RFC3339Nano),
		"exportId":     job.ID,
		"userId":       actor.ClerkUserID,
		"email":        actor.Email,
		"profile":      profile,
		"workspaces":   workspaces,
		"flipbooks":    books,
		"formatSchema": "flipverse.privacy-export.v1",
	}
	raw, err := json.MarshalIndent(bundle, "", "  ")
	if err != nil {
		_ = s.exports.MarkFailed(ctx, job.ID, actor.ClerkUserID, "Failed to encode export archive.")
		return
	}

	sumBytes := sha256.Sum256(raw)
	checksum := hex.EncodeToString(sumBytes[:])
	expiresAt := time.Now().UTC().Add(24 * time.Hour)

	var objectKey string
	if s.r2 != nil && s.r2.IsConfigured() {
		objectKey = fmt.Sprintf("exports/%s/%s.json", actor.ClerkUserID, job.ID)
		if err := s.r2.PutObject(ctx, objectKey, "application/json", raw); err != nil {
			if s.log != nil {
				s.log.Warn("r2 upload failed for privacy export; retaining database payload", slog.String("export_id", job.ID), slog.String("error", err.Error()))
			}
			objectKey = ""
		}
	}

	if err := s.exports.MarkCompleted(ctx, job.ID, actor.ClerkUserID, objectKey, checksum, raw, expiresAt); err != nil && s.log != nil {
		s.log.Warn("failed marking privacy export completed", slog.String("export_id", job.ID), slog.String("error", err.Error()))
	}
}

func (s *PrivacyService) GetExport(ctx context.Context, exportID, userID string) (PrivacyExportView, error) {
	rec, err := s.exports.GetOwnedMeta(ctx, exportID, userID)
	if err != nil {
		return PrivacyExportView{}, err
	}
	return s.withDownloadURL(ctx, rec), nil
}

func (s *PrivacyService) ListExports(ctx context.Context, userID string) ([]PrivacyExportView, error) {
	items, err := s.exports.ListByUser(ctx, userID, 10)
	if err != nil {
		return nil, err
	}
	views := make([]PrivacyExportView, 0, len(items))
	for _, it := range items {
		views = append(views, s.withDownloadURL(ctx, it))
	}
	return views, nil
}

func (s *PrivacyService) DownloadPayload(ctx context.Context, exportID, userID string) ([]byte, string, error) {
	rec, err := s.exports.GetOwned(ctx, exportID, userID)
	if err != nil {
		return nil, "", err
	}
	if rec.Status == "expired" || (rec.ExpiresAt != nil && time.Now().UTC().After(*rec.ExpiresAt)) {
		return nil, "", apperr.New(410, apperr.CodeNotFound, "This privacy export has expired. Generate a fresh export.")
	}
	if rec.Status != "completed" {
		return nil, "", apperr.Conflict(apperr.CodeConflict, "Export is still processing.")
	}
	if len(rec.Payload) > 0 {
		return rec.Payload, fmt.Sprintf("flipverse-export-%s.json", rec.ID[:8]), nil
	}
	if rec.ObjectKey != nil && *rec.ObjectKey != "" && s.r2 != nil && s.r2.IsConfigured() {
		rc, _, err := s.r2.GetObject(ctx, *rec.ObjectKey)
		if err != nil {
			return nil, "", apperr.ServiceUnavailable("Export file is temporarily unavailable.", err)
		}
		defer rc.Close()
		buf, readErr := io.ReadAll(io.LimitReader(rc, 50<<20))
		if readErr != nil {
			return nil, "", apperr.ServiceUnavailable("Failed reading export archive.", readErr)
		}
		return buf, fmt.Sprintf("flipverse-export-%s.json", rec.ID[:8]), nil
	}
	return nil, "", apperr.NotFound("Export payload unavailable.")
}

func (s *PrivacyService) withDownloadURL(ctx context.Context, rec repository.PrivacyExport) PrivacyExportView {
	view := PrivacyExportView{PrivacyExport: rec}
	if rec.Status != "completed" {
		return view
	}
	if rec.ExpiresAt != nil && time.Now().UTC().After(*rec.ExpiresAt) {
		view.Status = "expired"
		return view
	}
	if rec.ObjectKey != nil && *rec.ObjectKey != "" && s.r2 != nil && s.r2.IsConfigured() {
		if signed, err := s.r2.PresignGetObject(ctx, *rec.ObjectKey, 15*time.Minute); err == nil {
			view.DownloadURL = signed
			return view
		}
	}
	view.DownloadURL = fmt.Sprintf("/api/privacy/exports/%s/download", rec.ID)
	return view
}
