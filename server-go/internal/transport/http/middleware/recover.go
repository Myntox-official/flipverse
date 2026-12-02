package middleware

import (
	"log/slog"
	"net/http"
	"runtime/debug"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/transport/http/httpx"
)

// Recoverer catches panics in request handlers, logs safely, and writes a 500 JSON envelope.
func Recoverer(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					if log != nil {
						log.Error("panic recovered",
							slog.String("request_id", logger.RequestIDFromContext(r.Context())),
							slog.Any("panic", rec),
							slog.String("stack", string(debug.Stack())),
						)
					}
					httpx.WriteError(w, r, log, apperr.Internal("Internal server error.", nil))
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}
