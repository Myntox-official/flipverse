package middleware

import (
	"log/slog"
	"net/http"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/transport/http/httpx"
)

// OptionalClerkAuth verifies any Bearer or __session JWT and attaches AuthIdentity if valid.
func OptionalClerkAuth(client *clerk.Client) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if tok := clerk.ExtractToken(r); tok != "" {
				if id, ok := client.VerifyToken(r.Context(), tok); ok {
					next.ServeHTTP(w, r.WithContext(clerk.WithIdentity(r.Context(), id)))
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireClerkAuth enforces an authenticated AuthIdentity on the request context.
func RequireClerkAuth(client *clerk.Client, log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if _, ok := clerk.IdentityFromContext(r.Context()); ok {
				w.Header().Set("Cache-Control", "no-store")
				next.ServeHTTP(w, r)
				return
			}
			if tok := clerk.ExtractToken(r); tok != "" {
				id, reason, ok := client.VerifyTokenDetailed(r.Context(), tok)
				if ok {
					w.Header().Set("Cache-Control", "no-store")
					next.ServeHTTP(w, r.WithContext(clerk.WithIdentity(r.Context(), id)))
					return
				}
				switch reason {
				case "expired":
					httpx.WriteError(w, r, log, apperr.New(http.StatusUnauthorized, apperr.CodeAuthTokenExpired, "Your session expired. Please refresh or sign in again."))
					return
				default:
					httpx.WriteError(w, r, log, apperr.New(http.StatusUnauthorized, apperr.CodeAuthInvalidSignature, "Invalid authentication credentials."))
					return
				}
			}
			httpx.WriteError(w, r, log, apperr.Unauthorized(""))
		})
	}
}
