package domain

import "time"

// MediaStatus tracks direct-to-R2 presigned upload confirmation state.
type MediaStatus string

const (
	MediaPending MediaStatus = "pending"
	MediaActive  MediaStatus = "active"
	MediaDeleted MediaStatus = "deleted"
)

// MediaObject tracks an uploaded asset in Cloudflare R2.
type MediaObject struct {
	ID          string      `json:"id"`
	WorkspaceID string      `json:"workspaceId"`
	UploadedBy  string      `json:"uploadedBy"`
	ObjectKey   string      `json:"objectKey"`
	ContentType string      `json:"contentType"`
	SizeBytes   int64       `json:"sizeBytes"`
	Status      MediaStatus `json:"status"`
	CreatedAt   time.Time   `json:"createdAt"`
	UpdatedAt   time.Time   `json:"updatedAt"`
}
