package middleware

import (
	"log/slog"
	"math"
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
			r = r.WithContext(logger.WithErrorRecorder(logger.WithStageRecorder(r.Context())))
			rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(rec, r)

			latency := time.Since(start)
			latencyMs := math.Round(float64(latency.Microseconds())/100.0) / 10.0

			attrs := []any{
				slog.String("request_id", logger.RequestIDFromContext(r.Context())),
				slog.String("method", r.Method),
				slog.String("path", r.URL.Path),
				slog.Int("status", rec.status),
				slog.Float64("latency_ms", latencyMs),
			}
			if id, ok := clerk.IdentityFromContext(r.Context()); ok && id.ClerkUserID != "" {
				attrs = append(attrs, slog.String("user_id", id.ClerkUserID))
			}
			if rec.status >= 400 {
				if errSummary := logger.RequestError(r.Context()); errSummary != "" {
					attrs = append(attrs, slog.String("err", errSummary))
				}
			}
			attrs = append(attrs, logger.StageAttrs(r.Context())...)

			const statusClientClosed = 499
			isSlow := latency >= 300*time.Millisecond && rec.status != statusClientClosed
			if isSlow {
				attrs = append(attrs, slog.Bool("slow", true))
			}

			switch {
			case rec.status >= 500:
				log.Error("http_request", attrs...)
			case rec.status == http.StatusUnauthorized || rec.status == http.StatusNotFound || rec.status == statusClientClosed:
				log.Debug("http_request", attrs...)
			case isSlow || rec.status >= 400:
				log.Warn("http_request", attrs...)
			default:
				log.Info("http_request", attrs...)
			}
		})
	}
}
