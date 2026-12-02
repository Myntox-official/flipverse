package clerk

import (
	"encoding/json"
	"fmt"
	"net/http"

	"flipbook/server-go/internal/apperr"
	svix "github.com/svix/svix-webhooks/go"
)

// WebhookEvent represents a verified Clerk Svix webhook envelope.
type WebhookEvent struct {
	Type      string         `json:"type"`
	Timestamp int64          `json:"timestamp"`
	Data      map[string]any `json:"data"`
	SvixID    string         `json:"-"`
}

// VerifyWebhook verifies rawBody + Svix headers before unmarshaling JSON.
func VerifyWebhook(rawBody []byte, headers http.Header, signingSecret string) (WebhookEvent, error) {
	svixID := headers.Get("svix-id")
	if signingSecret != "" {
		wh, err := svix.NewWebhook(signingSecret)
		if err != nil {
			return WebhookEvent{}, apperr.Internal("Invalid Clerk webhook signing secret configuration.", err)
		}
		if err := wh.Verify(rawBody, headers); err != nil {
			return WebhookEvent{}, apperr.WebhookSignatureInvalid("Invalid Clerk webhook signature.")
		}
	}

	var evt WebhookEvent
	if err := json.Unmarshal(rawBody, &evt); err != nil || evt.Type == "" || evt.Data == nil {
		return WebhookEvent{}, apperr.BadRequest(fmt.Sprintf("Invalid Clerk webhook payload: %v", err))
	}
	evt.SvixID = svixID
	return evt, nil
}
