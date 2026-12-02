package r2

import (
	"context"
	"fmt"
	"time"

	"flipbook/server-go/internal/apperr"
	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

const MaxPresignedUploadBytes int64 = 100 << 20 // 100 MB

var allowedMIMETypes = map[string]string{
	"application/pdf": ".pdf",
	"image/png":       ".png",
	"image/jpeg":      ".jpg",
	"image/webp":      ".webp",
}

// ValidateUploadSpec enforces MIME allowlist and byte bounds before minting presigned PUT URLs.
func ValidateUploadSpec(contentType string, sizeBytes int64) (string, error) {
	ext, ok := allowedMIMETypes[contentType]
	if !ok {
		return "", apperr.Validation("Unsupported file content type.", apperr.FieldError{
			Field:   "contentType",
			Message: "allowed types: application/pdf, image/png, image/jpeg, image/webp",
		})
	}
	if sizeBytes < 0 || sizeBytes > MaxPresignedUploadBytes {
		return "", apperr.Validation("File size exceeds allowed limit.", apperr.FieldError{
			Field:   "sizeBytes",
			Message: fmt.Sprintf("must be between 0 and %d bytes", MaxPresignedUploadBytes),
		})
	}
	return ext, nil
}

// PresignPutObject creates a short-lived presigned PUT URL binding ContentType (and ContentLength when > 0).
func (c *Client) PresignPutObject(ctx context.Context, key, contentType string, sizeBytes int64, ttl time.Duration) (string, error) {
	if !c.IsConfigured() {
		return "", fmt.Errorf("cloudflare R2 is not configured")
	}
	input := &s3.PutObjectInput{
		Bucket:      aws.String(c.bucket),
		Key:         aws.String(key),
		ContentType: aws.String(contentType),
	}
	if sizeBytes > 0 {
		input.ContentLength = aws.Int64(sizeBytes)
	}
	out, err := c.presigner.PresignPutObject(ctx, input, s3.WithPresignExpires(ttl))
	if err != nil {
		return "", fmt.Errorf("presign PutObject(%s): %w", key, err)
	}
	return out.URL, nil
}

// PresignGetObject creates a short-lived presigned GET URL for private R2 assets.
func (c *Client) PresignGetObject(ctx context.Context, key string, ttl time.Duration) (string, error) {
	if !c.IsConfigured() {
		return "", fmt.Errorf("cloudflare R2 is not configured")
	}
	out, err := c.presigner.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(c.bucket),
		Key:    aws.String(key),
	}, s3.WithPresignExpires(ttl))
	if err != nil {
		return "", fmt.Errorf("presign GetObject(%s): %w", key, err)
	}
	return out.URL, nil
}
