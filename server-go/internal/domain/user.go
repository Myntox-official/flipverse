package domain

import "time"

// Plan represents one of the three canonical subscription tiers.
type Plan string

const (
	PlanFree       Plan = "free"
	PlanStandard   Plan = "standard"
	PlanEnterprise Plan = "enterprise"

	// StandardDailyShareLimit is the single source of truth for the Standard plan's daily UTC share cap.
	StandardDailyShareLimit = 200
)

// IsValid reports whether p is a valid plan tier.
func (p Plan) IsValid() bool {
	return p == PlanFree || p == PlanStandard || p == PlanEnterprise
}

// Role represents one of the three canonical workspace roles.
type Role string

const (
	RoleViewer Role = "viewer"
	RoleEditor Role = "editor"
	RoleAdmin  Role = "admin"
)

// IsValid reports whether r is a valid workspace role.
func (r Role) IsValid() bool {
	return r == RoleViewer || r == RoleEditor || r == RoleAdmin
}

// AuthIdentity represents verified Clerk authentication claims.
type AuthIdentity struct {
	ClerkUserID   string
	SessionID     string
	OrgID         string
	OrgRole       string
	Email         string
	EmailVerified bool
	Name          string
}

// User represents a persisted user profile.
type User struct {
	ID                   string    `json:"id"`
	Email                string    `json:"email"`
	Name                 string    `json:"name"`
	Role                 Role      `json:"role"`
	Plan                 Plan      `json:"plan"`
	IsSuspended          bool      `json:"isSuspended"`
	EbooksGeneratedCount int       `json:"ebooksGeneratedCount"`
	BillingStatus        string    `json:"billingStatus"`
	CreatedAt            time.Time `json:"createdAt"`
	UpdatedAt            time.Time `json:"updatedAt"`
}
