package clerk

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/domain"
	sdk "github.com/clerk/clerk-sdk-go/v2"
	clerkjwt "github.com/clerk/clerk-sdk-go/v2/jwt"
)

type identityCtxKey struct{}

var clerkDevIssuerRe = regexp.MustCompile(`^https://[a-zA-Z0-9.-]+\.clerk\.accounts\.dev$`)

type customClaims struct {
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	FullName      string `json:"full_name"`
}

// WithIdentity stores a verified AuthIdentity on ctx.
func WithIdentity(ctx context.Context, id domain.AuthIdentity) context.Context {
	return context.WithValue(ctx, identityCtxKey{}, id)
}

// IdentityFromContext retrieves the verified AuthIdentity if present.
func IdentityFromContext(ctx context.Context) (domain.AuthIdentity, bool) {
	id, ok := ctx.Value(identityCtxKey{}).(domain.AuthIdentity)
	return id, ok && id.ClerkUserID != ""
}

// RequireIdentity extracts the verified AuthIdentity from r or returns canonical AUTH_REQUIRED.
func RequireIdentity(r *http.Request) (domain.AuthIdentity, error) {
	id, ok := IdentityFromContext(r.Context())
	if !ok {
		return domain.AuthIdentity{}, apperr.Unauthorized("")
	}
	return id, nil
}

// ExtractToken reads a JWT from Authorization: Bearer or Clerk's __session cookie.
func ExtractToken(r *http.Request) string {
	authHeader := r.Header.Get("Authorization")
	if strings.HasPrefix(authHeader, "Bearer ") {
		if tok := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer ")); tok != "" {
			return tok
		}
	}
	if c, err := r.Cookie("__session"); err == nil && strings.TrimSpace(c.Value) != "" {
		return strings.TrimSpace(c.Value)
	}
	return ""
}

func (c *Client) isTrustedIssuer(iss string) bool {
	iss = strings.TrimRight(iss, "/")
	if iss == "" {
		return false
	}
	if c.issuerURL != "" {
		return iss == c.issuerURL
	}
	if !c.isLiveKey {
		return clerkDevIssuerRe.MatchString(iss)
	}
	return false
}

func peekTokenHeaderAndIssuer(token string) (kid, iss string, ok bool) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", "", false
	}
	hdrBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", "", false
	}
	pldBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", "", false
	}
	var hdr struct {
		Kid string `json:"kid"`
	}
	var pld struct {
		Iss string `json:"iss"`
	}
	if json.Unmarshal(hdrBytes, &hdr) != nil || json.Unmarshal(pldBytes, &pld) != nil {
		return "", "", false
	}
	return hdr.Kid, strings.TrimRight(pld.Iss, "/"), hdr.Kid != ""
}

// VerifyToken verifies a Clerk session JWT using cached JWKS, azp allowlist, and bounded leeway.
func (c *Client) VerifyToken(ctx context.Context, token string) (domain.AuthIdentity, bool) {
	id, _, ok := c.VerifyTokenDetailed(ctx, token)
	return id, ok
}

// VerifyTokenDetailed verifies a Clerk session JWT and classifies the failure reason (expired vs invalid signature).
func (c *Client) VerifyTokenDetailed(ctx context.Context, token string) (domain.AuthIdentity, string, bool) {
	if token == "" {
		return domain.AuthIdentity{}, "missing", false
	}
	kid, iss, ok := peekTokenHeaderAndIssuer(token)
	if !ok {
		return domain.AuthIdentity{}, "invalid", false
	}

	jwksURL := c.jwksURL
	if jwksURL == "" && c.isTrustedIssuer(iss) {
		jwksURL = iss + "/.well-known/jwks.json"
	}
	if jwksURL == "" {
		return domain.AuthIdentity{}, "invalid", false
	}

	jwk, err := c.getKeySet(ctx, jwksURL, kid)
	if err != nil {
		return domain.AuthIdentity{}, "invalid", false
	}

	params := &clerkjwt.VerifyParams{
		Token:  token,
		JWK:    jwk,
		Leeway: 30 * time.Second,
		CustomClaimsConstructor: func(_ context.Context) any {
			return &customClaims{}
		},
	}
	if len(c.authorizedParties) > 0 {
		params.AuthorizedPartyHandler = func(azp string) bool {
			normalized := strings.TrimRight(strings.TrimSpace(azp), "/")
			_, allowed := c.authorizedParties[normalized]
			return allowed
		}
	}

	claims, err := clerkjwt.Verify(ctx, params)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "expired") {
			return domain.AuthIdentity{}, "expired", false
		}
		return domain.AuthIdentity{}, "invalid", false
	}
	if claims == nil || claims.Subject == "" {
		return domain.AuthIdentity{}, "invalid", false
	}

	var cc customClaims
	if parsed, ok := claims.Custom.(*customClaims); ok && parsed != nil {
		cc = *parsed
	}
	name := cc.Name
	if name == "" {
		name = cc.FullName
	}

	orgID := ""
	orgRole := ""
	if claims.ActiveOrganizationID != "" {
		orgID = claims.ActiveOrganizationID
		orgRole = claims.ActiveOrganizationRole
	}

	return domain.AuthIdentity{
		ClerkUserID:   claims.Subject,
		SessionID:     claims.SessionID,
		OrgID:         orgID,
		OrgRole:       orgRole,
		Email:         cc.Email,
		EmailVerified: cc.EmailVerified,
		Name:          name,
	}, "", true
}

// Ensure sdk import is retained cleanly for SessionClaims helpers.
var _ = (*sdk.SessionClaims)(nil)
