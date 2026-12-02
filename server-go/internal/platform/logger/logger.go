package logger

import (
	"context"
	"io"
	"log/slog"
	"os"
	"strings"
)

type ctxKey struct{}

var sensitiveKeys = []string{
	"authorization",
	"cookie",
	"secret",
	"token",
	"password",
	"passcode",
	"access_key",
	"private_key",
}

// New creates a JSON slog.Logger with automatic PII/secret attribute redaction.
func New(env string, w io.Writer) *slog.Logger {
	if w == nil {
		w = os.Stdout
	}
	level := slog.LevelInfo
	if env == "development" {
		level = slog.LevelDebug
	}

	opts := &slog.HandlerOptions{
		Level: level,
		ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
			lower := strings.ToLower(a.Key)
			for _, sk := range sensitiveKeys {
				if strings.Contains(lower, sk) {
					return slog.String(a.Key, "[REDACTED]")
				}
			}
			return a
		},
	}

	return slog.New(slog.NewJSONHandler(w, opts))
}

// WithRequestID stores requestID on ctx for structured logging.
func WithRequestID(ctx context.Context, requestID string) context.Context {
	return context.WithValue(ctx, ctxKey{}, requestID)
}

// RequestIDFromContext retrieves requestID from ctx.
func RequestIDFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(ctxKey{}).(string); ok {
		return v
	}
	return ""
}
