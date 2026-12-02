package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"flipbook/server-go/internal/apperr"
	"github.com/go-playground/validator/v10"
)

var validate = validator.New()

func fieldErrCode(tag string) string {
	switch tag {
	case "required":
		return "REQUIRED"
	case "email":
		return "INVALID_EMAIL"
	case "min", "max", "gte", "lte", "len":
		return "OUT_OF_RANGE"
	case "oneof":
		return "INVALID_OPTION"
	case "url", "http_url":
		return "INVALID_URL"
	default:
		return "INVALID_FORMAT"
	}
}

// SanitizeJSONValue recursively removes prototype-pollution keys from decoded JSON maps.
func SanitizeJSONValue(v any) any {
	switch x := v.(type) {
	case map[string]any:
		clean := make(map[string]any, len(x))
		for k, val := range x {
			if k == "__proto__" || k == "constructor" || k == "prototype" {
				continue
			}
			clean[k] = SanitizeJSONValue(val)
		}
		return clean
	case []any:
		for i, item := range x {
			x[i] = SanitizeJSONValue(item)
		}
		return x
	default:
		return v
	}
}

// DecodeJSON reads a size-bounded JSON body into T, optionally permitting an empty body.
func DecodeJSON[T any](w http.ResponseWriter, r *http.Request, maxBytes int64, allowEmpty bool) (T, error) {
	var dst T
	if maxBytes <= 0 {
		maxBytes = 2 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&dst); err != nil {
		if errors.Is(err, io.EOF) && allowEmpty {
			return dst, nil
		}
		if errors.Is(err, io.EOF) {
			return dst, apperr.InvalidJSON("Request body must not be empty.")
		}
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return dst, apperr.PayloadTooLarge("Request body exceeds maximum allowed size.")
		}
		return dst, apperr.InvalidJSON("Invalid JSON request body.")
	}
	var extra any
	if err := dec.Decode(&extra); !errors.Is(err, io.EOF) {
		return dst, apperr.InvalidJSON("Trailing data after JSON body.")
	}
	if m, ok := any(dst).(map[string]any); ok {
		dst = SanitizeJSONValue(m).(T)
	}
	return dst, nil
}

// DecodeAndValidate enforces body size limits, rejects unknown JSON fields, and runs struct validation.
func DecodeAndValidate[T any](w http.ResponseWriter, r *http.Request, maxBytes int64) (T, error) {
	var dst T
	if maxBytes <= 0 {
		maxBytes = 2 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)

	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	if err := dec.Decode(&dst); err != nil {
		if errors.Is(err, io.EOF) {
			return dst, apperr.InvalidJSON("Request body must not be empty.")
		}
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return dst, apperr.PayloadTooLarge("Request body exceeds maximum allowed size.")
		}
		return dst, apperr.InvalidJSON("Invalid JSON request body.")
	}
	var extra any
	if err := dec.Decode(&extra); !errors.Is(err, io.EOF) {
		return dst, apperr.InvalidJSON("Trailing data after JSON body.")
	}

	if err := validate.Struct(dst); err != nil {
		var valErrs validator.ValidationErrors
		if errors.As(err, &valErrs) {
			fields := make([]apperr.FieldError, 0, len(valErrs))
			for _, fe := range valErrs {
				f := fe.Field()
				if len(f) > 0 {
					f = strings.ToLower(f[:1]) + f[1:]
				}
				fields = append(fields, apperr.FieldError{
					Field:   f,
					Code:    fieldErrCode(fe.Tag()),
					Message: "failed validation: " + fe.Tag(),
				})
			}
			return dst, apperr.Validation("Please correct the highlighted fields and try again.", fields...)
		}
		return dst, apperr.BadRequest("Request validation failed.")
	}

	return dst, nil
}
