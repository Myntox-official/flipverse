package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"flipbook/server-go/internal/config"
	"github.com/jackc/pgx/v5"
)

const migrationAdvisoryLockID int64 = 749201847

func main() {
	config.LoadDotEnv(".env.local", ".env", "../.env.local", "../.env")
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintf(os.Stderr, "config error: %v\n", err)
		os.Exit(1)
	}
	if cfg.DirectDatabaseURL == "" {
		fmt.Fprintln(os.Stderr, "DIRECT_DATABASE_URL (or DATABASE_URL) is required to run migrations")
		os.Exit(1)
	}

	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	conn, err := pgx.Connect(ctx, cfg.DirectDatabaseURL)
	if err != nil {
		log.Error("connect direct postgres failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	defer conn.Close(ctx)

	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, migrationAdvisoryLockID); err != nil {
		log.Error("advisory lock failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	defer func() {
		_, _ = conn.Exec(context.Background(), `SELECT pg_advisory_unlock($1)`, migrationAdvisoryLockID)
	}()

	if _, err := conn.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS public.schema_migrations (
			filename text PRIMARY KEY,
			applied_at timestamptz NOT NULL DEFAULT now()
		);
	`); err != nil {
		log.Error("create schema_migrations failed", slog.String("error", err.Error()))
		os.Exit(1)
	}

	entries, err := os.ReadDir("migrations")
	if err != nil {
		log.Error("read migrations dir failed", slog.String("error", err.Error()))
		os.Exit(1)
	}

	var sqlFiles []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") {
			sqlFiles = append(sqlFiles, e.Name())
		}
	}
	sort.Strings(sqlFiles)

	appliedCount := 0
	for _, name := range sqlFiles {
		var alreadyApplied bool
		if err := conn.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM public.schema_migrations WHERE filename = $1)`, name).Scan(&alreadyApplied); err != nil {
			log.Error("check migration state failed", slog.String("file", name), slog.String("error", err.Error()))
			os.Exit(1)
		}
		if alreadyApplied {
			log.Info("skipping applied migration", slog.String("file", name))
			continue
		}

		raw, err := os.ReadFile(filepath.Join("migrations", name))
		if err != nil {
			log.Error("read migration file failed", slog.String("file", name), slog.String("error", err.Error()))
			os.Exit(1)
		}
		log.Info("applying migration", slog.String("file", name))
		if _, err := conn.Exec(ctx, string(raw)); err != nil {
			log.Error("migration execution failed", slog.String("file", name), slog.String("error", err.Error()))
			os.Exit(1)
		}
		if _, err := conn.Exec(ctx, `INSERT INTO public.schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`, name); err != nil {
			log.Error("record migration failed", slog.String("file", name), slog.String("error", err.Error()))
			os.Exit(1)
		}
		appliedCount++
	}

	log.Info("all migrations applied successfully", slog.Int("total", len(sqlFiles)), slog.Int("newlyApplied", appliedCount))
}
