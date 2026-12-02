package middleware

import (
	"log/slog"
	"net/http"
	"time"

	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/logger"
)

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (sr *statusRecorder) WriteHeader(code int) {
	sr.status = code
	sr.ResponseWriter.WriteHeader(code)
}

// AccessLogger logs structured request metrics via slog without sensitive headers.
func AccessLogger(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(rec, r)

			userID := ""
			if id, ok := clerk.IdentityFromContext(r.Context()); ok {
				userID = id.ClerkUserID
			}

			log.Info("http_request",
				slog.String("request_id", logger.RequestIDFromContext(r.Context())),
				slog.String("method", r.Method),
				slog.String("path", r.URL.Path),
				slog.Int("status", rec.status),
				slog.Int64("latency_ms", time.Since(start).Milliseconds()),
				slog.String("user_id", userID),
			)
		})
	}
}
