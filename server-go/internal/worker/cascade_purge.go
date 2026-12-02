package worker

import (
	"context"
	"log/slog"
	"time"

	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/repository"
)

// CascadePurge permanently removes expired soft-deleted resources and expired privacy export artifacts.
type CascadePurge struct {
	flipbooks *repository.FlipbookRepo
	exports   *repository.PrivacyExportRepo
	r2        *r2.Client
	log       *slog.Logger
	interval  time.Duration
	retention time.Duration
}

// NewCascadePurge constructs a CascadePurge worker (30-day soft-delete retention).
func NewCascadePurge(flipbooks *repository.FlipbookRepo, exports *repository.PrivacyExportRepo, r2Client *r2.Client, log *slog.Logger) *CascadePurge {
	return &CascadePurge{
		flipbooks: flipbooks,
		exports:   exports,
		r2:        r2Client,
		log:       log,
		interval:  1 * time.Hour,
		retention: 30 * 24 * time.Hour,
	}
}

// Run executes periodic cascade purge sweeps until ctx is canceled.
func (w *CascadePurge) Run(ctx context.Context) {
	ticker := time.NewTicker(w.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			w.SweepOnce(ctx)
		}
	}
}

// SweepOnce runs one bounded purge pass cleanly (exported for unit tests).
func (w *CascadePurge) SweepOnce(ctx context.Context) {
	sweepCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	now := time.Now().UTC()
	cutoff := now.Add(-w.retention)

	if w.flipbooks != nil {
		if purgedKeys, err := w.flipbooks.PurgeSoftDeletedBefore(sweepCtx, cutoff, 50); err != nil {
			if w.log != nil {
				w.log.Warn("flipbook purge failed", slog.String("error", err.Error()))
			}
		} else if len(purgedKeys) > 0 && w.r2 != nil && w.r2.IsConfigured() {
			_ = w.r2.DeleteObjects(sweepCtx, purgedKeys)
		}
	}

	if w.exports != nil {
		if expired, err := w.exports.PurgeExpired(sweepCtx, now); err == nil && len(expired) > 0 && w.r2 != nil && w.r2.IsConfigured() {
			expKeys := make([]string, 0, len(expired))
			for _, exp := range expired {
				if exp.ObjectKey != nil && *exp.ObjectKey != "" {
					expKeys = append(expKeys, *exp.ObjectKey)
				}
			}
			_ = w.r2.DeleteObjects(sweepCtx, expKeys)
		}
	}
}
