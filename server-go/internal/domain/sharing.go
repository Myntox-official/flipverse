package domain

// ShareResourceType identifies the target entity of a polymorphic share link.
type ShareResourceType string

const (
	ShareResourceEbook      ShareResourceType = "ebook"
	ShareResourceChapter    ShareResourceType = "chapter"
	ShareResourceCollection ShareResourceType = "collection"
)

// IsValid reports whether t is a supported share resource type.
func (t ShareResourceType) IsValid() bool {
	return t == ShareResourceEbook || t == ShareResourceChapter || t == ShareResourceCollection
}

// ShareAccessMode defines who can open a share link.
type ShareAccessMode string

const (
	ShareAccessPublic     ShareAccessMode = "public"
	ShareAccessPasscode   ShareAccessMode = "passcode"
	ShareAccessOrgOnly    ShareAccessMode = "org_only"
	ShareAccessInviteOnly ShareAccessMode = "invite_only"
)

// IsValid reports whether m is a supported share access mode.
func (m ShareAccessMode) IsValid() bool {
	return m == ShareAccessPublic || m == ShareAccessPasscode || m == ShareAccessOrgOnly || m == ShareAccessInviteOnly
}

// ShareLink represents a unified polymorphic share link across ebooks, chapters, and collections.
type ShareLink struct {
	ID                  string            `json:"id"`
	Token               string            `json:"token"`
	ResourceType        ShareResourceType `json:"resourceType"`
	ResourceID          string            `json:"resourceId"`
	CreatedBy           string            `json:"-"`
	OrganizationID      *string           `json:"organizationId,omitempty"`
	Label               string            `json:"label"`
	AccessMode          ShareAccessMode   `json:"accessMode"`
	HasPasscode         bool              `json:"hasPasscode"`
	PasscodeHash        string            `json:"-"`
	AllowDownload       bool              `json:"allowDownload"`
	AllowPrint          bool              `json:"allowPrint"`
	AllowEmbed          bool              `json:"allowEmbed"`
	AllowedEmbedOrigins []string          `json:"allowedEmbedOrigins,omitempty"`
	IncludeSubfolders   bool              `json:"includeSubfolders"`
	ChapterStartPage    *int              `json:"chapterStartPage,omitempty"`
	ChapterEndPage      *int              `json:"chapterEndPage,omitempty"`
	AllowedEmails       []string          `json:"allowedEmails,omitempty"`
	ExpiresAt           *string           `json:"expiresAt,omitempty"`
	MaxViews            *int              `json:"maxViews,omitempty"`
	ViewCount           int               `json:"viewCount"`
	LastAccessedAt      *string           `json:"lastAccessedAt,omitempty"`
	RevokedAt           *string           `json:"revokedAt,omitempty"`
	CreatedAt           string            `json:"createdAt"`
	UpdatedAt           string            `json:"updatedAt"`
}

// ShareQuotaInfo describes a user's UTC daily share link quota.
type ShareQuotaInfo struct {
	UsedToday   int    `json:"usedToday"`
	DailyLimit  *int   `json:"dailyLimit"`
	ResetsAtUtc string `json:"resetsAtUtc"`
}

// ShareResolution is the sanitized public payload returned when resolving /s/:token.
type ShareResolution struct {
	ResourceType     ShareResourceType `json:"resourceType"`
	RequiresPasscode bool              `json:"requiresPasscode"`
	ShareLink        ShareLink         `json:"shareLink"`
	Flipbook         *Flipbook         `json:"flipbook,omitempty"`
	Collection       *Collection       `json:"collection,omitempty"`
	Books            []Flipbook        `json:"books,omitempty"`
}
