package util_test

import (
	"testing"

	"flipbook/server-go/internal/util"
)

func BenchmarkHMACSignBase64URL(b *testing.B) {
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		_ = util.HMACSignBase64URL("fid:asset/path:1700000000", "super-secret-key")
	}
}

func BenchmarkIsUUID(b *testing.B) {
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		if !util.IsUUID("550e8400-e29b-41d4-a716-446655440000") {
			b.Fatal("expected valid UUID")
		}
	}
}
