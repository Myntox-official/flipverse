package middleware

import (
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/transport/http/httpx"
)

type rateBucket struct {
	count   int
	resetAt time.Time
}

// RateLimiter enforces bounded per-IP / per-user fixed-window rate limits with X-RateLimit-* and Retry-After headers.
// ponytail: single-process in-memory fixed-window map+mutex without eviction; move to Redis sliding window when scaling past 1 instance.
type RateLimiter struct {
	mu      sync.Mutex
	buckets map[string]rateBucket
	max     int
	window  time.Duration
}

// NewRateLimiter creates a RateLimiter.
func NewRateLimiter(maxRequests int, window time.Duration) *RateLimiter {
	return &RateLimiter{
		buckets: make(map[string]rateBucket),
		max:     maxRequests,
		window:  window,
	}
}

func clientKey(r *http.Request) string {
	if id, ok := clerk.IdentityFromContext(r.Context()); ok {
		return "u:" + id.ClerkUserID
	}
	if cfIP := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cfIP != "" {
		if ip := net.ParseIP(cfIP); ip != nil {
			return "ip:" + ip.String()
		}
	}
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		first, _, _ := strings.Cut(xff, ",")
		if ip := net.ParseIP(strings.TrimSpace(first)); ip != nil {
			return "ip:" + ip.String()
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return "ip:" + r.RemoteAddr
	}
	return "ip:" + host
}

// Middleware returns an http.Handler middleware enforcing the configured rate limit.
func (rl *RateLimiter) Middleware(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := clientKey(r)
			now := time.Now()

			rl.mu.Lock()
			if len(rl.buckets) > 4096 {
				for k, v := range rl.buckets {
					if now.After(v.resetAt) {
						delete(rl.buckets, k)
					}
				}
			}
			b, ok := rl.buckets[key]
			if !ok || now.After(b.resetAt) {
				b = rateBucket{count: 1, resetAt: now.Add(rl.window)}
			} else {
				b.count++
			}
			rl.buckets[key] = b
			remaining := max(0, rl.max-b.count)
			allowed := b.count <= rl.max
			retrySec := max(1, int(time.Until(b.resetAt).Seconds()))
			resetUnix := b.resetAt.Unix()
			rl.mu.Unlock()

			w.Header().Set("X-RateLimit-Limit", strconv.Itoa(rl.max))
			w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(remaining))
			w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(resetUnix, 10))

			if !allowed {
				httpx.WriteError(w, r, log, apperr.RateLimited(retrySec, "Too many requests. Please slow down."))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
