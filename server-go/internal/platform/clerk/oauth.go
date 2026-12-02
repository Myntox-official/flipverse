package clerk

import (
	"context"
	"fmt"
	"strings"

	"flipbook/server-go/internal/apperr"
	"github.com/clerk/clerk-sdk-go/v2/user"
)

// OAuthTokenInfo holds non-secret metadata + scoped token returned server-side only (never logged).
type OAuthTokenInfo struct {
	Provider string   `json:"provider"`
	Token    string   `json:"-"`
	Scopes   []string `json:"scopes"`
}

// FetchOAuthAccessToken retrieves a user's external OAuth token via Clerk SDK v2 and enforces scopes.
func (c *Client) FetchOAuthAccessToken(ctx context.Context, clerkUserID, provider string, requiredScopes ...string) (OAuthTokenInfo, error) {
	if clerkUserID == "" || provider == "" {
		return OAuthTokenInfo{}, apperr.BadRequest("clerkUserID and provider are required")
	}

	list, err := user.ListOAuthAccessTokens(ctx, &user.ListOAuthAccessTokensParams{
		ID:       clerkUserID,
		Provider: provider,
	})
	if err != nil {
		return OAuthTokenInfo{}, apperr.Forbidden(apperr.CodeOAuthReconnect, fmt.Sprintf("OAuth connection for %s must be reconnected.", provider))
	}
	if list == nil || len(list.OAuthAccessTokens) == 0 || list.OAuthAccessTokens[0].Token == "" {
		return OAuthTokenInfo{}, apperr.Forbidden(apperr.CodeOAuthReconnect, fmt.Sprintf("No active %s OAuth token found. Please reconnect your account.", provider))
	}

	tok := list.OAuthAccessTokens[0]
	if len(requiredScopes) > 0 {
		have := make(map[string]struct{}, len(tok.Scopes))
		for _, s := range tok.Scopes {
			have[strings.TrimSpace(s)] = struct{}{}
		}
		for _, reqScope := range requiredScopes {
			if _, ok := have[reqScope]; !ok {
				return OAuthTokenInfo{}, apperr.Forbidden(apperr.CodeOAuthReconnect, fmt.Sprintf("Missing required %s OAuth scope %q. Please reconnect.", provider, reqScope))
			}
		}
	}

	return OAuthTokenInfo{
		Provider: tok.Provider,
		Token:    tok.Token,
		Scopes:   tok.Scopes,
	}, nil
}

// FetchUserProfile retrieves a user's primary email and display name from Clerk Backend API.
func (c *Client) FetchUserProfile(ctx context.Context, clerkUserID string) (email string, name string, err error) {
	if clerkUserID == "" {
		return "", "", apperr.BadRequest("clerkUserID is required")
	}
	u, err := user.Get(ctx, clerkUserID)
	if err != nil {
		return "", "", fmt.Errorf("fetch clerk user: %w", err)
	}
	if u == nil {
		return "", "", nil
	}
	if u.PrimaryEmailAddressID != nil {
		for _, ea := range u.EmailAddresses {
			if ea.ID == *u.PrimaryEmailAddressID && ea.EmailAddress != "" {
				email = ea.EmailAddress
				break
			}
		}
	}
	if email == "" && len(u.EmailAddresses) > 0 {
		email = u.EmailAddresses[0].EmailAddress
	}
	var first, last string
	if u.FirstName != nil {
		first = strings.TrimSpace(*u.FirstName)
	}
	if u.LastName != nil {
		last = strings.TrimSpace(*u.LastName)
	}
	name = strings.TrimSpace(first + " " + last)
	if name == "" && u.Username != nil {
		name = strings.TrimSpace(*u.Username)
	}
	return email, name, nil
}
