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

	var httpBuf bytes.Buffer
	httpLog := New("development", &httpBuf)
	httpLog.Info("http_request",
		"request_id", "req_33e24aec11223344",
		"method", "GET",
		"path", "/api/plans",
		"status", 200,
		"latency_ms", 0.4,
	)
	httpLog.Warn("http_request",
		"request_id", "req_2a41c8758bf14afa",
		"method", "GET",
		"path", "/api/ebooks",
		"status", 200,
		"latency_ms", 591.2,
		"stage_flipbooks_list_db_ms", int64(591),
		"slow", true,
	)
	httpOut := httpBuf.String()
	lines := strings.Split(strings.TrimSpace(httpOut), "\n")
	if len(lines) != 2 {
		t.Fatalf("expected 2 single-line http_request entries, got %d:\n%s", len(lines), httpOut)
	}
	if strings.Contains(lines[0], "user_id") || !strings.Contains(lines[0], "0.4ms") || !strings.Contains(lines[0], "req=33e24aec") {
		t.Fatalf("unexpected compact http line 0: %s", lines[0])
	}
	if !strings.Contains(lines[1], "flipbooks_list_db=591ms") || !strings.Contains(lines[1], "[SLOW]") || !strings.Contains(lines[1], "req=2a41c875") {
		t.Fatalf("unexpected slow http line 1: %s", lines[1])
	}
}
