package httpx

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
)

type sampleDTO struct {
	Email string `json:"email" validate:"required,email"`
}

func TestDecodeAndValidate(t *testing.T) {
	// Unknown field rejected
	req := httptest.NewRequest(http.MethodPost, "/", bytes.NewBufferString(`{"email":"a@b.com","extra":1}`))
	rec := httptest.NewRecorder()
	if _, err := DecodeAndValidate[sampleDTO](rec, req, 1024); err == nil {
		t.Fatalf("expected unknown field to be rejected")
	}

	// Validation error returns 422 details
	badReq := httptest.NewRequest(http.MethodPost, "/", bytes.NewBufferString(`{"email":"not-an-email"}`))
	badRec := httptest.NewRecorder()
	_, err := DecodeAndValidate[sampleDTO](badRec, badReq, 1024)
	if err == nil {
		t.Fatalf("expected validation error")
	}
	appErr := apperr.AsAppError(err)
	if appErr.Status != http.StatusUnprocessableEntity || len(appErr.Details) != 1 {
		t.Fatalf("unexpected error mapping: %+v", appErr)
	}

	// Valid DTO passes
	okReq := httptest.NewRequest(http.MethodPost, "/", bytes.NewBufferString(`{"email":"user@example.com"}`))
	okRec := httptest.NewRecorder()
	got, err := DecodeAndValidate[sampleDTO](okRec, okReq, 1024)
	if err != nil || got.Email != "user@example.com" {
		t.Fatalf("expected valid decode, got %+v err=%v", got, err)
	}
}

func TestHandleCanonicalErrorEnvelope(t *testing.T) {
	log := logger.New("test", &bytes.Buffer{})
	h := Handle(log, func(_ http.ResponseWriter, _ *http.Request) error {
		return apperr.Forbidden(apperr.CodePlanUpgrade, "Upgrade required").WithMeta("upgradeUrl", "/pricing")
	})
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	h.ServeHTTP(rec, req)
	body := rec.Body.Bytes()
	if rec.Code != http.StatusForbidden ||
		!bytes.Contains(body, []byte("FORBIDDEN_PLAN")) ||
		!bytes.Contains(body, []byte(`"status":403`)) ||
		!bytes.Contains(body, []byte(`"retryable":false`)) ||
		!bytes.Contains(body, []byte(`"upgradeUrl":"/pricing"`)) {
		t.Fatalf("unexpected error envelope: %d %s", rec.Code, rec.Body.String())
	}
}

func TestHandlePreservesUpstreamTimeoutCause(t *testing.T) {
	var logBuf bytes.Buffer
	log := logger.New("production", &logBuf)
	h := Handle(log, func(_ http.ResponseWriter, _ *http.Request) error {
		return postgres.MapError(context.DeadlineExceeded, "")
	})
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/api/ebooks/book-1/publish-settings", nil)
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusGatewayTimeout {
		t.Fatalf("expected 504 status, got %d: %s", rec.Code, rec.Body.String())
	}
	if !bytes.Contains(rec.Body.Bytes(), []byte("UPSTREAM_TIMEOUT")) {
		t.Fatalf("expected UPSTREAM_TIMEOUT code, got %s", rec.Body.String())
	}
	if bytes.Contains(rec.Body.Bytes(), []byte("context deadline exceeded")) {
		t.Fatalf("client response leaked internal cause: %s", rec.Body.String())
	}
	logged := logBuf.String()
	if !bytes.Contains([]byte(logged), []byte("context deadline exceeded")) {
		t.Fatalf("expected server log to preserve non-null cause, got: %s", logged)
	}
}
