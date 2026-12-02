package main

import (
	"context"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/util"
)

type migrationRow struct {
	id           string
	storagePath  string
	thumbnailURL string
}

type migrationStats struct {
	TotalScanned    int
	Uploaded        int
	AlreadyMigrated int
	MissingOnDisk   int
	Failed          int
}

func isLocalLegacyPath(val string) bool {
	v := strings.TrimSpace(val)
	if v == "" {
		return false
	}
	lower := strings.ToLower(v)
	if strings.HasPrefix(lower, "http://") ||
		strings.HasPrefix(lower, "https://") ||
		strings.HasPrefix(lower, "data:") ||
		strings.HasPrefix(lower, "tenants/") ||
		strings.HasPrefix(lower, "flipbooks/") {
		return false
	}
	return strings.HasPrefix(v, "/uploads/") || !strings.Contains(v, "://")
}

func detectMIME(ext string, head []byte) string {
	switch ext {
	case ".pdf":
		return "application/pdf"
	case ".webp":
		return "image/webp"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	default:
		return http.DetectContentType(head)
	}
}

func main() {
	execute := flag.Bool("execute", false, "Apply uploads and DB updates (default is dry-run)")
	dryRun := flag.Bool("dry-run", true, "Preview migration without modifying R2 or Postgres")
	sourceDir := flag.String("source-dir", "./uploads", "Path to legacy local uploads directory")
	flag.Parse()

	isExecute := *execute
	if isExecute {
		*dryRun = false
	}

	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	config.LoadDotEnv(".env.local", ".env", "../.env.local", "../.env")
	cfg, err := config.Load()
	if err != nil {
		log.Error("config load failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	if cfg.DatabaseURL == "" {
		log.Error("DATABASE_URL is required")
		os.Exit(1)
	}
	r2Client := r2.NewClient(cfg)
	if !r2Client.IsConfigured() {
		log.Error("Cloudflare R2 credentials are required")
		os.Exit(1)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	pool, err := postgres.NewPool(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Error("postgres pool init failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	defer pool.Close()

	rows, err := pool.Query(ctx, `
		SELECT id::text, COALESCE(storage_path, ''), COALESCE(thumbnail_url, '')
		FROM public.flipbooks
		WHERE deleted_at IS NULL`)
	if err != nil {
		log.Error("query flipbooks failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	var items []migrationRow
	for rows.Next() {
		var r migrationRow
		if scanErr := rows.Scan(&r.id, &r.storagePath, &r.thumbnailURL); scanErr != nil {
			rows.Close()
			log.Error("scan flipbook failed", slog.String("error", scanErr.Error()))
			os.Exit(1)
		}
		items = append(items, r)
	}
	rows.Close()

	var stats migrationStats
	for _, item := range items {
		stats.TotalScanned++
		needsSource := isLocalLegacyPath(item.storagePath)
		needsCover := isLocalLegacyPath(item.thumbnailURL)
		if !needsSource && !needsCover {
			stats.AlreadyMigrated++
			continue
		}

		newStoragePath := item.storagePath
		newThumbURL := item.thumbnailURL

		migrateField := func(rawPath, kind string) (string, bool) {
			rel := strings.TrimPrefix(strings.TrimSpace(rawPath), "/uploads/")
			rel = strings.TrimLeft(rel, "/")
			diskPath := filepath.Join(*sourceDir, filepath.FromSlash(rel))
			f, openErr := os.Open(diskPath)
			if openErr != nil {
				log.Warn("missing local file", slog.String("flipbook_id", item.id), slog.String("path", diskPath))
				stats.MissingOnDisk++
				return rawPath, false
			}
			defer f.Close()

			info, statErr := f.Stat()
			if statErr != nil {
				stats.Failed++
				return rawPath, false
			}
			var head [512]byte
			n, _ := io.ReadFull(f, head[:])
			_, _ = f.Seek(0, io.SeekStart)

			ext := strings.ToLower(filepath.Ext(diskPath))
			if ext == "" {
				ext = ".bin"
			}
			ct := detectMIME(ext, head[:n])
			key := fmt.Sprintf("flipbooks/%s/%s/%s%s", item.id, kind, util.NewUUIDv4(), ext)

			if *dryRun {
				log.Info("dry-run would upload", slog.String("flipbook_id", item.id), slog.String("disk", diskPath), slog.String("r2_key", key))
				return key, true
			}

			if size, _, headErr := r2Client.HeadObject(ctx, key); headErr == nil && size == info.Size() {
				stats.AlreadyMigrated++
				return key, true
			}

			if upErr := r2Client.PutObjectStream(ctx, key, ct, f, info.Size()); upErr != nil {
				log.Error("r2 upload failed", slog.String("flipbook_id", item.id), slog.String("error", upErr.Error()))
				stats.Failed++
				return rawPath, false
			}
			stats.Uploaded++
			return key, true
		}

		changed := false
		if needsSource {
			if k, ok := migrateField(item.storagePath, "source"); ok {
				newStoragePath = k
				changed = true
			}
		}
		if needsCover {
			if k, ok := migrateField(item.thumbnailURL, "cover"); ok {
				newThumbURL = k
				changed = true
			}
		}

		if changed && !*dryRun {
			tx, txErr := pool.Begin(ctx)
			if txErr != nil {
				stats.Failed++
				continue
			}
			if _, execErr := tx.Exec(ctx, `
				UPDATE public.flipbooks
				SET storage_path = NULLIF($2, ''),
				    thumbnail_url = NULLIF($3, ''),
				    updated_at = now()
				WHERE id = $1::uuid`, item.id, newStoragePath, newThumbURL); execErr != nil {
				_ = tx.Rollback(ctx)
				stats.Failed++
				continue
			}
			if commitErr := tx.Commit(ctx); commitErr != nil {
				stats.Failed++
			}
		}
	}

	log.Info("migration summary",
		slog.Bool("dry_run", *dryRun),
		slog.Int("total_scanned", stats.TotalScanned),
		slog.Int("uploaded", stats.Uploaded),
		slog.Int("already_migrated", stats.AlreadyMigrated),
		slog.Int("missing_on_disk", stats.MissingOnDisk),
		slog.Int("failed", stats.Failed),
	)
}
