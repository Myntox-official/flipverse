package domain

// Flipbook mirrors the camelCase JSON contract expected by the React frontend.
type Flipbook struct {
	ID                  string         `json:"id"`
	UserID              string         `json:"userId,omitempty"`
	WorkspaceID         string         `json:"workspaceId,omitempty"`
	OrgID               *string        `json:"orgId,omitempty"`
	CollectionID        *string        `json:"collectionId,omitempty"`
	Categories          []Category     `json:"categories,omitempty"`
	CreatedBy           string         `json:"createdBy,omitempty"`
	Slug                string         `json:"slug"`
	Title               string         `json:"title"`
	Subtitle            string         `json:"subtitle,omitempty"`
	Description         string         `json:"description,omitempty"`
	StoragePath         *string        `json:"storagePath,omitempty"`
	ThumbnailURL        *string        `json:"thumbnailUrl,omitempty"`
	ManifestURL         *string        `json:"manifestUrl,omitempty"`
	R2Prefix            *string        `json:"r2Prefix,omitempty"`
	ProcessingStatus    string         `json:"processingStatus,omitempty"`
	Pages               []any          `json:"pages"`
	PageManifest        []any          `json:"pageManifest,omitempty"`
	Settings            map[string]any `json:"settings"`
	StyleConfig         map[string]any `json:"styleConfig,omitempty"`
	LeadFormConfig      map[string]any `json:"leadFormConfig,omitempty"`
	ReaderInputConfig   map[string]any `json:"readerInputConfig,omitempty"`
	Hotspots            []any          `json:"hotspots,omitempty"`
	Visibility          string         `json:"visibility"`
	PublishStatus       string         `json:"publishStatus,omitempty"`
	AccessMode          string         `json:"accessMode,omitempty"`
	AllowedEmbedOrigins []string       `json:"allowedEmbedOrigins,omitempty"`
	Status              string         `json:"status,omitempty"`
	PasswordProtected   bool           `json:"passwordProtected"`
	PasswordHash        string         `json:"-"`
	AllowDownload       bool           `json:"allowDownload"`
	AllowPrint          bool           `json:"allowPrint"`
	AllowAIAssistant    bool           `json:"allowAiAssistant"`
	SizeBytes           int64          `json:"sizeBytes"`
	Views               int            `json:"views"`
	ViewsCount          int            `json:"viewsCount"`
	Version             int            `json:"version"`
	DeletedAt           *string        `json:"deletedAt,omitempty"`
	CreatedAt           string         `json:"createdAt"`
	UpdatedAt           string         `json:"updatedAt"`
}

// Collection represents a user or organization folder for organizing ebooks (max depth 3).
type Collection struct {
	ID             string  `json:"id"`
	UserID         string  `json:"userId,omitempty"`
	OrganizationID *string `json:"organizationId,omitempty"`
	ParentID       *string `json:"parentId,omitempty"`
	Name           string  `json:"name"`
	Color          string  `json:"color"`
	BookCount      int     `json:"bookCount"`
	Depth          int     `json:"depth"`
	CreatedAt      string  `json:"createdAt"`
	UpdatedAt      string  `json:"updatedAt"`
}

// CollectionListResponse bundles collections with workspace-wide All and Unfiled counts.
type CollectionListResponse struct {
	Collections  []Collection `json:"collections"`
	TotalCount   int          `json:"totalCount"`
	UnfiledCount int          `json:"unfiledCount"`
}

// Category represents a workspace-scoped customizable ebook category.
type Category struct {
	ID             string  `json:"id"`
	UserID         string  `json:"userId,omitempty"`
	OrganizationID *string `json:"organizationId,omitempty"`
	Name           string  `json:"name"`
	Slug           string  `json:"slug"`
	Color          string  `json:"color"`
	EbookCount     int     `json:"ebookCount,omitempty"`
	CreatedAt      string  `json:"createdAt,omitempty"`
}
