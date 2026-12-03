package clerk

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"flipbook/server-go/internal/apperr"
	svix "github.com/svix/svix-webhooks/go"
)

// WebhookEvent represents a verified Clerk Svix webhook envelope.
type WebhookEvent struct {
	Type        string         `json:"type"`
	Timestamp   int64          `json:"timestamp"`
	Data        map[string]any `json:"data"`
	SvixID      string         `json:"-"`
	PayloadHash string         `json:"-"`
}

// VerifyWebhook verifies rawBody + Svix headers before unmarshaling JSON.
func VerifyWebhook(rawBody []byte, headers http.Header, signingSecret string) (WebhookEvent, error) {
	svixID := headers.Get("svix-id")
	if strings.TrimSpace(signingSecret) == "" {
		return WebhookEvent{}, apperr.New(http.StatusServiceUnavailable, "WEBHOOK_NOT_CONFIGURED", "Clerk webhook signing secret is not configured.")
	}
	wh, err := svix.NewWebhook(signingSecret)
	if err != nil {
		return WebhookEvent{}, apperr.Internal("Invalid Clerk webhook signing secret configuration.", err)
	}
	if err := wh.Verify(rawBody, headers); err != nil {
		return WebhookEvent{}, apperr.WebhookSignatureInvalid("Invalid Clerk webhook signature.")
	}

	var evt WebhookEvent
	if err := json.Unmarshal(rawBody, &evt); err != nil || evt.Type == "" || evt.Data == nil {
		return WebhookEvent{}, apperr.BadRequest(fmt.Sprintf("Invalid Clerk webhook payload: %v", err))
	}
	sum := sha256.Sum256(rawBody)
	evt.SvixID = svixID
	evt.PayloadHash = hex.EncodeToString(sum[:])
	return evt, nil
}
