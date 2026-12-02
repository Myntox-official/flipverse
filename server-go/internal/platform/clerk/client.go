package clerk

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/config"
	sdk "github.com/clerk/clerk-sdk-go/v2"
	"github.com/go-jose/go-jose/v4"
	"golang.org/x/sync/singleflight"
)

type cachedJWKS struct {
	set       *jose.JSONWebKeySet
	fetchedAt time.Time
}

// Client wraps Clerk SDK configuration and a singleflight-protected JWKS cache.
type Client struct {
	issuerURL         string
	jwksURL           string
	isLiveKey         bool
	authorizedParties map[string]struct{}
	httpClient        *http.Client

	mu    sync.RWMutex
	cache map[string]cachedJWKS
	sf    singleflight.Group
}

// NewClient initializes Clerk SDK v2 (when ClerkSecretKey is set) and a cached JWKS store.
func NewClient(cfg config.Config) *Client {
	if cfg.ClerkSecretKey != "" {
		sdk.SetKey(cfg.ClerkSecretKey)
	}
	azp := make(map[string]struct{}, len(cfg.ClerkAuthorizedParties))
	for _, party := range cfg.ClerkAuthorizedParties {
		if trimmed := strings.TrimRight(strings.TrimSpace(party), "/"); trimmed != "" {
			azp[trimmed] = struct{}{}
		}
	}
	return &Client{
		issuerURL:         strings.TrimRight(cfg.ClerkIssuerURL, "/"),
		jwksURL:           cfg.ClerkJWKSURL,
		isLiveKey:         strings.HasPrefix(cfg.ClerkSecretKey, "sk_live_"),
		authorizedParties: azp,
		httpClient:        &http.Client{Timeout: 5 * time.Second},
		cache:             make(map[string]cachedJWKS),
	}
}

func (c *Client) getKeySet(ctx context.Context, jwksURL, kid string) (*sdk.JSONWebKey, error) {
	c.mu.RLock()
	entry, ok := c.cache[jwksURL]
	c.mu.RUnlock()

	if ok && time.Since(entry.fetchedAt) < 5*time.Minute && entry.set != nil {
		if keys := entry.set.Key(kid); len(keys) > 0 {
			alg := keys[0].Algorithm
			if alg == "" {
				alg = string(jose.RS256)
			}
			return &sdk.JSONWebKey{Key: keys[0].Key, KeyID: kid, Algorithm: alg}, nil
		}
	}

	val, err, _ := c.sf.Do(jwksURL, func() (any, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, jwksURL, nil)
		if err != nil {
			return nil, fmt.Errorf("create jwks request: %w", err)
		}
		resp, err := c.httpClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("fetch jwks: %w", err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("jwks endpoint returned status %d", resp.StatusCode)
		}

		var keySet jose.JSONWebKeySet
		if err := json.NewDecoder(resp.Body).Decode(&keySet); err != nil {
			return nil, fmt.Errorf("decode jwks: %w", err)
		}

		c.mu.Lock()
		c.cache[jwksURL] = cachedJWKS{set: &keySet, fetchedAt: time.Now()}
		c.mu.Unlock()
		return &keySet, nil
	})
	if err != nil {
		return nil, err
	}

	set, ok := val.(*jose.JSONWebKeySet)
	if !ok || set == nil {
		return nil, fmt.Errorf("jwk kid %q not found", kid)
	}
	keys := set.Key(kid)
	if len(keys) == 0 {
		return nil, fmt.Errorf("jwk kid %q not found", kid)
	}
	alg := keys[0].Algorithm
	if alg == "" {
		alg = string(jose.RS256)
	}
	return &sdk.JSONWebKey{Key: keys[0].Key, KeyID: kid, Algorithm: alg}, nil
}
