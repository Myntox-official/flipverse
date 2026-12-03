package middleware

import (
	"net/http"
	"strings"
)

// CORSSecurity applies strict CORS allowlists and defensive HTTP security headers.
func CORSSecurity(allowedOrigins []string, appOrigin, env string) func(http.Handler) http.Handler {
	allowed := map[string]bool{}
	if env != "production" {
		allowed["http://localhost:5173"] = true
		allowed["http://127.0.0.1:5173"] = true
	}
	if appOrigin != "" {
		allowed[strings.TrimRight(appOrigin, "/")] = true
	}
	for _, o := range allowedOrigins {
		if trimmed := strings.TrimRight(strings.TrimSpace(o), "/"); trimmed != "" {
			allowed[trimmed] = true
		}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("X-Frame-Options", "SAMEORIGIN")
			w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
			w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
			if env == "production" {
				w.Header().Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
			}
			if r.Header.Get("Authorization") != "" ||
				strings.HasPrefix(r.URL.Path, "/api/auth") ||
				strings.HasPrefix(r.URL.Path, "/api/workspaces") ||
				strings.HasPrefix(r.URL.Path, "/api/billing") ||
				strings.HasPrefix(r.URL.Path, "/api/developer") ||
				strings.HasPrefix(r.URL.Path, "/api/privacy") {
				w.Header().Set("Cache-Control", "private, no-store")
			}

			origin := strings.TrimRight(r.Header.Get("Origin"), "/")
			if origin != "" && allowed[origin] {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Org-Id, X-Request-ID, If-Match, Idempotency-Key")
				w.Header().Set("Access-Control-Expose-Headers", "ETag, X-Request-ID, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Vary", "Origin")
			}
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
