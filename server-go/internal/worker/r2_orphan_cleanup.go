package worker

import (
	"context"
	"log/slog"
	"time"

	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
	"golang.org/x/sync/errgroup"
)

// R2OrphanCleanup periodically removes abandoned pending or soft-deleted R2 objects with bounded concurrency.
type R2OrphanCleanup struct {
	r2       *r2.Client
	media    *repository.MediaRepo
	log      *slog.Logger
	interval time.Duration
	maxAge   time.Duration
}

// NewR2OrphanCleanup constructs an R2OrphanCleanup worker.
func NewR2OrphanCleanup(r2Client *r2.Client, media *repository.MediaRepo, log *slog.Logger) *R2OrphanCleanup {
	return &R2OrphanCleanup{
		r2:       r2Client,
		media:    media,
		log:      log,
		interval: 15 * time.Minute,
		maxAge:   24 * time.Hour,
	}
}

// Run blocks until ctx is canceled, executing periodic bounded cleanup sweeps.
func (w *R2OrphanCleanup) Run(ctx context.Context) {
	if !w.r2.IsConfigured() {
		<-ctx.Done()
		return
	}
	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			w.sweepOnce(ctx)
		}
	}
}

func (w *R2OrphanCleanup) sweepOnce(ctx context.Context) {
	sweepCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	stale, err := w.media.ListStalePendingOrDeleted(sweepCtx, time.Now().UTC().Add(-w.maxAge), 50)
	if err != nil {
		w.log.Warn("r2 orphan sweep query failed", slog.String("error", err.Error()))
		return
	}
	if len(stale) == 0 {
		return
	}

	g, gCtx := errgroup.WithContext(sweepCtx)
	g.SetLimit(4)
	for _, item := range stale {
		item := item
		g.Go(func() error {
			if err := w.r2.DeleteObject(gCtx, item.ObjectKey); err != nil {
				w.log.Warn("r2 orphan delete failed", slog.String("key", item.ObjectKey), slog.String("error", err.Error()))
				return nil
			}
			_ = w.media.MarkDeleted(gCtx, item.WorkspaceID, item.ID)
			return nil
		})
	}
	_ = g.Wait()
}
