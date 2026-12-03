package handler

import (
	"io"
	"log/slog"
	"net/http"
	"slices"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/platform/logger"
	"flipbook/server-go/internal/service"
	"flipbook/server-go/internal/transport/http/httpx"
)

// ClerkWebhookHandler verifies Svix raw payloads and delegates idempotent processing to WebhookService.
type ClerkWebhookHandler struct {
	cfg        config.Config
	webhookSvc *service.WebhookService
}

// NewClerkWebhookHandler constructs a ClerkWebhookHandler.
func NewClerkWebhookHandler(cfg config.Config, webhookSvc *service.WebhookService) *ClerkWebhookHandler {
	return &ClerkWebhookHandler{cfg: cfg, webhookSvc: webhookSvc}
}

func (h *ClerkWebhookHandler) Handle(w http.ResponseWriter, r *http.Request) error {
	const maxWebhookBytes = 1 << 20 // 1 MB
	r.Body = http.MaxBytesReader(w, r.Body, maxWebhookBytes)
	rawBody, err := io.ReadAll(r.Body)
	if err != nil {
		return apperr.BadRequest("Failed to read webhook payload.")
	}

	evt, err := clerk.VerifyWebhook(rawBody, r.Header, h.cfg.ClerkWebhookSigningSecret)
	if err != nil {
		slog.Warn("clerk_webhook_rejected",
			slog.String("request_id", logger.RequestIDFromContext(r.Context())),
			slog.String("svix_id", r.Header.Get("svix-id")),
			slog.String("outcome", "rejected"),
		)
		return err
	}

	processed, err := h.webhookSvc.ProcessClerkEvent(r.Context(), evt)
	if err != nil {
		return err
	}

	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"received":  true,
		"processed": processed,
		"type":      evt.Type,
	})
	return nil
}

func (h *ClerkWebhookHandler) ListDeadLetters(w http.ResponseWriter, r *http.Request) error {
	id, err := clerk.RequireIdentity(r)
	if err != nil {
		return err
	}
	if !slices.Contains(h.cfg.AdminUserIDs, id.ClerkUserID) {
		return apperr.Forbidden(apperr.CodeForbidden, "Admin privileges required to inspect webhook dead letters.")
	}
	items, err := h.webhookSvc.ListDeadLetters(r.Context(), 50)
	if err != nil {
		return err
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"deadLetters": items})
	return nil
}
