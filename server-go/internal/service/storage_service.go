package service

import (
	"context"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
)

// StorageService orchestrates quota/MIME validation, R2 presigning, confirmation, and deletion.
type StorageService struct {
	r2    *r2.Client
	media *repository.MediaRepo
}

// NewStorageService constructs a StorageService.
func NewStorageService(r2Client *r2.Client, media *repository.MediaRepo) *StorageService {
	return &StorageService{r2: r2Client, media: media}
}

// PresignUploadResult holds the minted presigned PUT URL and tracked media ID.
type PresignUploadResult struct {
	MediaID   string `json:"mediaId"`
	ObjectKey string `json:"objectKey"`
	UploadURL string `json:"uploadUrl"`
	ExpiresIn int    `json:"expiresIn"`
	MaxBytes  int64  `json:"maxBytes"`
}

// InitPresignedUpload validates MIME & size, builds a tenant-isolated key, records pending metadata, and signs PUT URL.
func (s *StorageService) InitPresignedUpload(ctx context.Context, workspaceID, userID, category, contentType string, sizeBytes int64) (PresignUploadResult, error) {
	ext, err := r2.ValidateUploadSpec(contentType, sizeBytes)
	if err != nil {
		return PresignUploadResult{}, err
	}
	key, err := r2.BuildTenantObjectKey(workspaceID, category, ext)
	if err != nil {
		return PresignUploadResult{}, err
	}
	obj, err := s.media.CreatePending(ctx, domain.MediaObject{
		WorkspaceID: workspaceID,
		UploadedBy:  userID,
		ObjectKey:   key,
		ContentType: contentType,
		SizeBytes:   sizeBytes,
	})
	if err != nil {
		return PresignUploadResult{}, err
	}

	const ttl = 10 * time.Minute
	var uploadURL string
	if s.r2.IsConfigured() {
		uploadURL, err = s.r2.PresignPutObject(ctx, key, contentType, sizeBytes, ttl)
		if err != nil {
			return PresignUploadResult{}, apperr.Internal("Failed to sign R2 upload URL.", err)
		}
	}

	return PresignUploadResult{
		MediaID:   obj.ID,
		ObjectKey: key,
		UploadURL: uploadURL,
		ExpiresIn: int(ttl.Seconds()),
		MaxBytes:  r2.MaxPresignedUploadBytes,
	}, nil
}

// ConfirmUpload verifies object existence in R2 via HeadObject before marking the record active.
func (s *StorageService) ConfirmUpload(ctx context.Context, workspaceID, mediaID string) (domain.MediaObject, error) {
	obj, err := s.media.GetByID(ctx, workspaceID, mediaID)
	if err != nil {
		return domain.MediaObject{}, err
	}
	verifiedSize := obj.SizeBytes
	if s.r2.IsConfigured() {
		sz, _, headErr := s.r2.HeadObject(ctx, obj.ObjectKey)
		if headErr != nil {
			return domain.MediaObject{}, apperr.BadRequest("Uploaded object not found in R2 storage.")
		}
		verifiedSize = sz
	}
	if err := s.media.MarkActive(ctx, obj.ID, verifiedSize); err != nil {
		return domain.MediaObject{}, err
	}
	obj.Status = domain.MediaActive
	obj.SizeBytes = verifiedSize
	return obj, nil
}

// PresignDownload verifies tenant scoping and returns a short-lived R2 GET URL.
func (s *StorageService) PresignDownload(ctx context.Context, workspaceID, mediaID string) (string, error) {
	obj, err := s.media.GetByID(ctx, workspaceID, mediaID)
	if err != nil {
		return "", err
	}
	if !s.r2.IsConfigured() {
		return "", apperr.New(503, apperr.CodeServiceUnavailable, "Cloudflare R2 is not configured.")
	}
	url, err := s.r2.PresignGetObject(ctx, obj.ObjectKey, 5*time.Minute)
	if err != nil {
		return "", apperr.Internal("Failed to sign download URL.", err)
	}
	return url, nil
}

// DeleteMedia marks the metadata row deleted and removes the R2 object.
func (s *StorageService) DeleteMedia(ctx context.Context, workspaceID, mediaID string) error {
	obj, err := s.media.GetByID(ctx, workspaceID, mediaID)
	if err != nil {
		return err
	}
	if err := s.media.MarkDeleted(ctx, workspaceID, mediaID); err != nil {
		return err
	}
	if s.r2.IsConfigured() {
		_ = s.r2.DeleteObject(ctx, obj.ObjectKey)
	}
	return nil
}
