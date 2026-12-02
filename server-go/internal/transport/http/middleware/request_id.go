package middleware

import (
	"net/http"

	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/util"
)

// RequestID ensures every request has an X-Request-ID propagated through ctx and response headers.
func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-ID")
		if id == "" {
			id = util.NewUUIDv4()
		}
		w.Header().Set("X-Request-ID", id)
		ctx := logger.WithRequestID(r.Context(), id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
