package httpx_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"flipbook/server-go/internal/transport/http/httpx"
)

func BenchmarkWriteJSON(b *testing.B) {
	payload := map[string]any{
		"id":         "550e8400-e29b-41d4-a716-446655440000",
		"title":      "Benchmark Flipbook",
		"visibility": "public",
		"viewsCount": 42,
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		rec := httptest.NewRecorder()
		httpx.WriteJSON(rec, http.StatusOK, payload)
	}
}

func BenchmarkSanitizeJSONValue(b *testing.B) {
	input := map[string]any{
		"theme": "dark",
		"nested": map[string]any{
			"__proto__": map[string]any{"bad": true},
			"allow":     true,
		},
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = httpx.SanitizeJSONValue(input)
	}
}
