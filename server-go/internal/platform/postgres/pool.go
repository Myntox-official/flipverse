package postgres

import (
	"context"
	"fmt"
	"math/rand/v2"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// NewPool initializes a Neon-tuned pgxpool.Pool using transaction-pooler safe defaults.
// Returns (nil, nil) when databaseURL is empty so local fallback mode stays supported.
func NewPool(ctx context.Context, databaseURL string) (*pgxpool.Pool, error) {
	if databaseURL == "" {
		return nil, nil
	}

	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse postgres config: %w", err)
	}

	// Neon serverless scale-to-zero and -pooler tuning
	cfg.MaxConns = 20
	cfg.MinConns = 2
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.MaxConnIdleTime = 5 * time.Minute
	cfg.HealthCheckPeriod = 1 * time.Minute
	cfg.ConnConfig.ConnectTimeout = 10 * time.Second
	// Use simple protocol to avoid extra Parse/Describe round-trips and prepared statement collisions on Neon PgBouncer.
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("create pgxpool: %w", err)
	}
	return pool, nil
}

// PingWithRetry absorbs Neon serverless scale-to-zero wake-up latency using bounded jittered retries.
func PingWithRetry(ctx context.Context, pool *pgxpool.Pool, attempts int) error {
	if pool == nil {
		return nil
	}
	if attempts < 1 {
		attempts = 1
	}
	var lastErr error
	for i := 0; i < attempts; i++ {
		pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		lastErr = pool.Ping(pingCtx)
		cancel()
		if lastErr == nil {
			return nil
		}
		if i+1 < attempts {
			backoff := time.Duration(100*(1<<i)) * time.Millisecond
			jitter := time.Duration(rand.IntN(75)) * time.Millisecond
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(backoff + jitter):
			}
		}
	}
	return lastErr
}

// PoolStats returns lightweight pgxpool telemetry for /readyz observability.
func PoolStats(pool *pgxpool.Pool) map[string]any {
	if pool == nil {
		return nil
	}
	st := pool.Stat()
	return map[string]any{
		"acquiredConns":     st.AcquiredConns(),
		"idleConns":         st.IdleConns(),
		"totalConns":        st.TotalConns(),
		"maxConns":          st.MaxConns(),
		"emptyAcquireCount": st.EmptyAcquireCount(),
	}
}
