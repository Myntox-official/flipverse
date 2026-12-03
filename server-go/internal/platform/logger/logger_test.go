package logger

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestLoggerFormatsAndRedaction(t *testing.T) {
	t.Setenv("NO_COLOR", "1")

	var devBuf bytes.Buffer
	devLog := New("development", &devBuf)
	devLog.Error("request failed",
		"request_id", "req_123",
		"method", "PATCH",
		"path", "/api/ebooks/abc/publish-settings",
		"status", 504,
		"token", "super_secret_token",
	)
	out := devBuf.String()
	for _, want := range []string{"[ERROR]", "request failed", "request_id:", "req_123", "PATCH", "504", "[REDACTED]"} {
		if !strings.Contains(out, want) {
			t.Fatalf("expected pretty dev log to contain %q, got:\n%s", want, out)
		}
	}
	if strings.Contains(out, "super_secret_token") {
		t.Fatalf("expected secret token to be redacted in dev log")
	}

	var prodBuf bytes.Buffer
	prodLog := New("production", &prodBuf)
	prodLog.Info("http_request", "status", 200, "passcode", "secret123")
	var parsed map[string]any
	if err := json.Unmarshal(prodBuf.Bytes(), &parsed); err != nil {
		t.Fatalf("expected valid JSON in production mode, got %v: %s", err, prodBuf.String())
	}
	if parsed["passcode"] != "[REDACTED]" {
		t.Fatalf("expected passcode redacted in production JSON, got %v", parsed["passcode"])
	}
}
