package httpx

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/platform/logger"
)

// HandlerFunc allows thin HTTP handlers to return typed errors cleanly.
type HandlerFunc func(w http.ResponseWriter, r *http.Request) error

// Handle adapts a HandlerFunc into a standard http.HandlerFunc with centralized error translation.
func Handle(log *slog.Logger, fn HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := fn(w, r); err != nil {
			WriteError(w, r, log, err)
		}
	}
}

// WriteJSON writes a JSON response with status code.
func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

// WriteNoContent sends HTTP 204 No Content.
func WriteNoContent(w http.ResponseWriter) {
	w.WriteHeader(http.StatusNoContent)
}

// ErrorEnvelope matches the canonical RFC 9457-inspired SaaS error contract.
type ErrorEnvelope struct {
	Status    int                 `json:"status"`
	Code      apperr.Code         `json:"code"`
	Message   string              `json:"message"`
	RequestID string              `json:"requestId,omitempty"`
	Timestamp string              `json:"timestamp"`
	Retryable bool                `json:"retryable"`
	Errors    []apperr.FieldError `json:"errors,omitempty"`
	Meta      map[string]any      `json:"meta,omitempty"`
}

// WriteError translates any error into the canonical JSON error envelope without leaking internals.
func WriteError(w http.ResponseWriter, r *http.Request, log *slog.Logger, err error) {
	appErr := apperr.AsAppError(err)
	reqID := logger.RequestIDFromContext(r.Context())
	errMsg := appErr.Message
	if appErr.Status >= 500 && appErr.Cause != nil {
		errMsg = appErr.Cause.Error()
	}
	logger.RecordRequestError(r.Context(), string(appErr.Code), errMsg)

	if appErr.Status >= 500 && log != nil && logger.IsJSONLogger(log) {
		causeMsg := "<none>"
		errType := ""
		if appErr.Cause != nil {
			causeMsg = appErr.Cause.Error()
			errType = fmt.Sprintf("%T", appErr.Cause)
		}
		attrs := []any{
			slog.String("request_id", reqID),
			slog.String("method", r.Method),
			slog.String("path", r.URL.Path),
			slog.String("code", string(appErr.Code)),
			slog.Int("status", appErr.Status),
			slog.String("cause", causeMsg),
		}
		if errType != "" {
			attrs = append(attrs, slog.String("err_type", errType))
		}
		log.Error("request failed", attrs...)
	}

	if reqID != "" {
		w.Header().Set("X-Request-ID", reqID)
	}
	meta := make(map[string]any, len(appErr.Meta)+1)
	for k, v := range appErr.Meta {
		meta[k] = v
	}
	if appErr.RetryAfter > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(appErr.RetryAfter))
		if _, exists := meta["retryAfterSeconds"]; !exists {
			meta["retryAfterSeconds"] = appErr.RetryAfter
		}
	}

	env := ErrorEnvelope{
		Status:    appErr.Status,
		Code:      appErr.Code,
		Message:   appErr.Message,
		RequestID: reqID,
		Timestamp: time.Now().UTC().Format(time.RFC3339Nano),
		Retryable: appErr.IsRetryable(),
		Errors:    appErr.Details,
	}
	if len(meta) > 0 {
		env.Meta = meta
	}
	WriteJSON(w, appErr.Status, env)
}
