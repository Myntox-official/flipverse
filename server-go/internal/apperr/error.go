package apperr

import (
	"errors"
	"fmt"
	"net/http"
)

// FieldError describes a single validation failure.
type FieldError struct {
	Field   string `json:"field"`
	Code    string `json:"code,omitempty"`
	Message string `json:"message"`
}

// AppError is a typed domain/application error safe to map to HTTP responses without leaking internals.
type AppError struct {
	Code       Code
	Status     int
	Message    string
	Details    []FieldError
	Meta       map[string]any
	Cause      error
	RetryAfter int
	Retryable  *bool
}

func (e *AppError) Error() string {
	if e.Cause != nil {
		return fmt.Sprintf("%s: %s (%v)", e.Code, e.Message, e.Cause)
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func (e *AppError) Unwrap() error { return e.Cause }

// WithMeta attaches safe response metadata (e.g. upgradeUrl, requiredRole, currentVersion).
func (e *AppError) WithMeta(key string, val any) *AppError {
	if e.Meta == nil {
		e.Meta = make(map[string]any)
	}
	e.Meta[key] = val
	return e
}

// IsRetryable returns true when the operation may succeed on retry.
func (e *AppError) IsRetryable() bool {
	if e.Retryable != nil {
		return *e.Retryable
	}
	return IsRetryable(e.Code, e.Status)
}

// New constructs an AppError.
func New(status int, code Code, message string) *AppError {
	return &AppError{Status: status, Code: code, Message: message}
}

// WithCause attaches the underlying root-cause error for internal structured logs
// without exposing internal DB/network details to the HTTP client response.
func (e *AppError) WithCause(err error) *AppError {
	if e != nil && err != nil {
		e.Cause = err
	}
	return e
}

func Validation(message string, fields ...FieldError) *AppError {
	for i := range fields {
		if fields[i].Code == "" {
			fields[i].Code = "INVALID_VALUE"
		}
	}
	return &AppError{Status: http.StatusUnprocessableEntity, Code: CodeValidation, Message: message, Details: fields}
}

func BadRequest(message string) *AppError {
	return &AppError{Status: http.StatusBadRequest, Code: CodeValidation, Message: message}
}

func InvalidJSON(message string) *AppError {
	if message == "" {
		message = "Malformed JSON request payload."
	}
	return &AppError{Status: http.StatusBadRequest, Code: CodeInvalidJSON, Message: message}
}

func PayloadTooLarge(message string) *AppError {
	if message == "" {
		message = "Request body exceeds maximum allowed size."
	}
	return &AppError{Status: http.StatusRequestEntityTooLarge, Code: CodePayloadTooLarge, Message: message}
}

func Unauthorized(message string) *AppError {
	if message == "" {
		message = "Authentication required. Provide a valid Bearer token."
	}
	return &AppError{Status: http.StatusUnauthorized, Code: CodeUnauthorized, Message: message}
}

func Forbidden(code Code, message string) *AppError {
	if code == "" {
		code = CodeForbidden
	}
	return &AppError{Status: http.StatusForbidden, Code: code, Message: message}
}

func NotFound(message string) *AppError {
	if message == "" {
		message = "Resource not found."
	}
	return &AppError{Status: http.StatusNotFound, Code: CodeNotFound, Message: message}
}

func Conflict(code Code, message string) *AppError {
	if code == "" {
		code = CodeConflict
	}
	return &AppError{Status: http.StatusConflict, Code: code, Message: message}
}

func StaleVersion(message string, currentVersion int) *AppError {
	if message == "" {
		message = "This item was updated elsewhere. Review changes and retry."
	}
	return (&AppError{Status: http.StatusConflict, Code: CodeStaleVersion, Message: message}).WithMeta("currentVersion", currentVersion)
}

func RateLimited(retryAfterSeconds int, message string) *AppError {
	if retryAfterSeconds < 1 {
		retryAfterSeconds = 1
	}
	return (&AppError{Status: http.StatusTooManyRequests, Code: CodeRateLimited, Message: message, RetryAfter: retryAfterSeconds}).
		WithMeta("retryAfterSeconds", retryAfterSeconds)
}

func WebhookSignatureInvalid(message string) *AppError {
	if message == "" {
		message = "Invalid webhook signature."
	}
	return &AppError{Status: http.StatusUnauthorized, Code: CodeWebhookSignatureInvalid, Message: message}
}

func ServiceUnavailable(message string, cause error) *AppError {
	if message == "" {
		message = "Service temporarily unavailable."
	}
	return &AppError{Status: http.StatusServiceUnavailable, Code: CodeServiceUnavailable, Message: message, Cause: cause}
}

func Internal(message string, cause error) *AppError {
	return &AppError{Status: http.StatusInternalServerError, Code: CodeInternal, Message: message, Cause: cause}
}

// AsAppError extracts an *AppError if present, otherwise wraps unknown errors as Internal.
func AsAppError(err error) *AppError {
	if err == nil {
		return nil
	}
	var appErr *AppError
	if errors.As(err, &appErr) {
		return appErr
	}
	return Internal("An unexpected internal error occurred.", err)
}
