package handler

import (
	"context"
	"net/http"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/postgres"
	"flipbook/server-go/internal/platform/r2"
	"flipbook/server-go/internal/transport/http/httpx"
	"github.com/jackc/pgx/v5/pgxpool"
)

// HealthHandler serves /healthz, /readyz, /api/health, and /api/storage/status.
type HealthHandler struct {
	cfg  config.Config
	pool *pgxpool.Pool
	r2   *r2.Client
}

// NewHealthHandler constructs a HealthHandler.
func NewHealthHandler(cfg config.Config, pool *pgxpool.Pool, r2Client *r2.Client) *HealthHandler {
	return &HealthHandler{cfg: cfg, pool: pool, r2: r2Client}
}

func (h *HealthHandler) Liveness(w http.ResponseWriter, _ *http.Request) error {
	httpx.WriteJSON(w, http.StatusOK, map[string]string{
		"status":    "alive",
		"runtime":   "go",
		"timestamp": time.Now().UTC().Format(time.RFC3339Nano),
	})
	return nil
}

func (h *HealthHandler) Readiness(w http.ResponseWriter, r *http.Request) error {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()

	dbState := h.dbStatus(ctx)
	if dbState == "error" {
		return apperr.ServiceUnavailable("PostgreSQL dependency is not ready.", nil).WithMeta("checks", map[string]string{"postgres": "error"})
	}

	r2State := h.r2Status(ctx)
	if r2State == "error" {
		return apperr.ServiceUnavailable("Object storage dependency is not ready.", nil).WithMeta("checks", map[string]string{"postgres": dbState, "r2Storage": "error"})
	}

	resp := map[string]any{
		"status":    "ready",
		"postgres":  dbState,
		"r2Storage": r2State,
		"checks": map[string]string{
			"postgres":  dbState,
			"r2Storage": r2State,
		},
	}
	if stats := postgres.PoolStats(h.pool); stats != nil {
		resp["pool"] = stats
	}
	httpx.WriteJSON(w, http.StatusOK, resp)
	return nil
}

func (h *HealthHandler) GetHealth(w http.ResponseWriter, r *http.Request) error {
	turnstile := "dev-bypass"
	if h.cfg.TurnstileSecretKey != "" {
		turnstile = "configured"
	}
	ai := "heuristic-fallback"
	if h.cfg.CloudflareAPIToken != "" && h.cfg.CloudflareAccountID != "" {
		ai = "configured"
	}
	domains := "local-dev"
	if h.cfg.CloudflareZoneID != "" && h.cfg.CloudflareAPIToken != "" {
		domains = "configured"
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"runtime":   "go",
		"timestamp": time.Now().UTC().Format(time.RFC3339Nano),
		"services": map[string]string{
			"postgres":          h.dbStatus(r.Context()),
			"r2Storage":         h.r2Status(r.Context()),
			"turnstile":         turnstile,
			"cloudflareAI":      ai,
			"cloudflareDomains": domains,
		},
	})
	return nil
}

func (h *HealthHandler) GetStorageStatus(w http.ResponseWriter, _ *http.Request) error {
	configured := h.r2.IsConfigured()
	provider := "cloudflare-r2"
	var pub, bucket any
	if h.r2.PublicBase() != "" {
		pub = h.r2.PublicBase()
	}
	if h.r2.Bucket() != "" {
		bucket = h.r2.Bucket()
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"provider":   provider,
		"configured": configured,
		"publicUrl":  pub,
		"bucket":     bucket,
	})
	return nil
}

func (h *HealthHandler) dbStatus(ctx context.Context) string {
	if h.pool == nil {
		return "not-configured"
	}
	if err := postgres.PingWithRetry(ctx, h.pool, 2); err != nil {
		return "error"
	}
	return "configured"
}

func (h *HealthHandler) r2Status(ctx context.Context) string {
	if !h.r2.IsConfigured() {
		return "not-configured"
	}
	checkCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	if err := h.r2.HeadBucket(checkCtx); err != nil {
		return "error"
	}
	return "configured"
}
