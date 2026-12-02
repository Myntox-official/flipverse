package r2_test

import (
	"context"
	"os"
	"testing"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/r2"
)

func TestR2LiveIntegration(t *testing.T) {
	if os.Getenv("RUN_R2_INTEGRATION") != "1" {
		t.Skip("set RUN_R2_INTEGRATION=1 to run live Cloudflare R2 integration test")
	}
	config.LoadDotEnv("../../../.env")
	cfg, err := config.Load()
	if err != nil {
		t.Fatalf("config.Load: %v", err)
	}
	client := r2.NewClient(cfg)
	if !client.IsConfigured() {
		t.Fatalf("R2 client is not configured; check R2_* env vars")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	if err := client.HeadBucket(ctx); err != nil {
		t.Fatalf("HeadBucket(%s): %v", client.Bucket(), err)
	}

	const key = "_healthcheck/r2-verify.txt"
	payload := []byte("flipverse-r2-ok")
	if err := client.PutObject(ctx, key, "text/plain", payload); err != nil {
		t.Fatalf("PutObject: %v", err)
	}
	defer func() { _ = client.DeleteObject(context.Background(), key) }()

	size, ct, err := client.HeadObject(ctx, key)
	if err != nil {
		t.Fatalf("HeadObject: %v", err)
	}
	if size != int64(len(payload)) || ct != "text/plain" {
		t.Fatalf("unexpected metadata: size=%d ct=%q", size, ct)
	}

	if _, err := client.PresignPutObject(ctx, key, "text/plain", int64(len(payload)), 5*time.Minute); err != nil {
		t.Fatalf("PresignPutObject: %v", err)
	}
	if _, err := client.PresignGetObject(ctx, key, 5*time.Minute); err != nil {
		t.Fatalf("PresignGetObject: %v", err)
	}
}
