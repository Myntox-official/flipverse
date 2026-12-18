package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"flipbook/server-go/internal/service"
	transporthttp "flipbook/server-go/internal/transport/http"
	"flipbook/server-go/internal/transport/http/handler"
	"flipbook/server-go/internal/worker"
	"flipbook/server-go/migrations"
)

func main() {
	config.LoadDotEnv(".env.local", ".env", "../.env.local", "../.env", "../frontend/.env.local", "../frontend/.env")
	cfg, err := config.Load()
	if err != nil {
		slog.New(slog.NewJSONHandler(os.Stderr, nil)).Error("config validation failed", slog.String("error", err.Error()))
		os.Exit(1)
	}

	log := logger.New(cfg.Env, os.Stdout)
	if cfg.ClerkSecretKey != "" && cfg.ClerkIssuerURL == "" && cfg.ClerkJWKSURL == "" {
		log.Warn("clerk jwt verification disabled: set CLERK_ISSUER_URL or CLERK_JWKS_URL so authenticated requests are not rejected with 401")
	}
	rootCtx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()

	pool, err := postgres.NewPool(rootCtx, cfg.DatabaseURL)
	if err != nil {
		log.Error("neon postgres pool init failed", slog.String("error", err.Error()))
		os.Exit(1)
	}
	if pool != nil {
		defer pool.Close()
		migCtx, migCancel := context.WithTimeout(rootCtx, 45*time.Second)
		if err := postgres.RunMigrations(migCtx, pool, migrations.FS, log); err != nil {
			log.Error("startup migrations failed", slog.String("error", err.Error()))
			if cfg.Env == "production" {
				migCancel()
				os.Exit(1)
			}
		}
		migCancel()
	}

	txm := postgres.NewTxManager(pool)
	clerkClient := clerk.NewClient(cfg)
	r2Client := r2.NewClient(cfg)

	// Repositories
	userRepo := repository.NewUserRepo(txm)
	wsRepo := repository.NewWorkspaceRepo(txm)
	webhookRepo := repository.NewWebhookEventRepo(txm)
	auditRepo := repository.NewAuditRepo(txm)
	mediaRepo := repository.NewMediaRepo(txm)
	flipbookRepo := repository.NewFlipbookRepo(txm)
	collectionRepo := repository.NewCollectionRepo(txm, flipbookRepo)
	sharingRepo := repository.NewSharingRepo(txm, flipbookRepo, collectionRepo)
	exportRepo := repository.NewPrivacyExportRepo(txm)

	// Services
	authSvc := service.NewAuthService(cfg, txm, userRepo, wsRepo, clerkClient).WithR2(r2Client)
	wsSvc := service.NewWorkspaceService(txm, wsRepo, auditRepo).WithAuthInvalidator(authSvc)
	storageSvc := service.NewStorageService(r2Client, mediaRepo)
	webhookSvc := service.NewWebhookService(txm, webhookRepo, userRepo).WithWorkspaces(wsRepo).WithAuthInvalidator(authSvc)
	privacySvc := service.NewPrivacyService(exportRepo, userRepo, wsRepo, flipbookRepo, r2Client, log)
	sharingRepo.SetShareMutationCallback(authSvc.InvalidateUser)

	// Background workers (bounded via rootCtx)
	var wg sync.WaitGroup
	cleanupWorker := worker.NewR2OrphanCleanup(r2Client, mediaRepo, log)
	wg.Add(1)
	go func() {
		defer wg.Done()
		cleanupWorker.Run(rootCtx)
	}()
	purgeWorker := worker.NewCascadePurge(flipbookRepo, exportRepo, r2Client, log)
	wg.Add(1)
	go func() {
		defer wg.Done()
		purgeWorker.Run(rootCtx)
	}()

	// HTTP Transport
	categoryRepo := repository.NewCategoryRepo(txm)
	mediaVaultRepo := repository.NewMediaVaultRepo(txm)
	mediaVaultHandler := handler.NewMediaVaultHandler(cfg, txm, r2Client, mediaVaultRepo, authSvc)
	flipbookHandler := handler.NewFlipbookHandler(cfg, r2Client, flipbookRepo, txm)
	flipbookHandler.SetCategoryRepo(categoryRepo)
	flipbookHandler.SetMediaVault(mediaVaultHandler)
	platformHandler := handler.NewPlatformHandler(cfg, txm, flipbookRepo)
	platformHandler.SetMediaVault(mediaVaultHandler)
	authSvc.WithShareCountContextFn(func(ctx context.Context, userID string) int {
		return platformHandler.SharesUsedToday(userID) + sharingRepo.SharesUsedToday(ctx, userID)
	})
	sharingHandler := handler.NewSharingHandler(cfg, sharingRepo)
	sharingHandler.SetMediaVault(mediaVaultHandler)
	sharingHandler.SetR2Client(r2Client)
	collectionHandler := handler.NewCollectionHandler(txm, collectionRepo)
	collectionHandler.SetAuthService(authSvc)
	categoryHandler := handler.NewCategoryHandler(txm, categoryRepo)
	categoryHandler.SetAuthService(authSvc)
	router := transporthttp.NewRouter(cfg, log, clerkClient, transporthttp.Handlers{
		Health:      handler.NewHealthHandler(cfg, pool, r2Client),
		Auth:        handler.NewAuthHandler(authSvc),
		Webhook:     handler.NewClerkWebhookHandler(cfg, webhookSvc),
		WS:          handler.NewWorkspaceHandler(cfg, wsSvc),
		Media:       handler.NewMediaHandler(cfg, storageSvc, wsSvc),
		MediaVault:  mediaVaultHandler,
		Flipbook:    flipbookHandler,
		Platform:    platformHandler,
		Privacy:     handler.NewPrivacyHandler(privacySvc),
		Collections: collectionHandler,
		Categories:  categoryHandler,
		Sharing:     sharingHandler,
	})
	srv := transporthttp.NewServer(cfg, router)

	go func() {
		log.Info("api server listening", slog.String("port", cfg.Port), slog.String("env", cfg.Env))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("http server error", slog.String("error", err.Error()))
			cancel()
		}
	}()

	<-rootCtx.Done()
	log.Info("shutdown signal received; draining connections")

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer shutdownCancel()
	if err := transporthttp.Shutdown(shutdownCtx, srv); err != nil {
		log.Error("http shutdown error", slog.String("error", err.Error()))
	}
	wg.Wait()
	privacySvc.Wait()
	log.Info("server shutdown complete")
}
