package http

import (
	"log/slog"
	"net/http"
	"net/http/pprof"
	"slices"
	"time"

	"flipbook/server-go/internal/apperr"
	"flipbook/server-go/internal/config"
	"flipbook/server-go/internal/platform/clerk"
	"flipbook/server-go/internal/transport/http/handler"
	"flipbook/server-go/internal/transport/http/httpx"
	"flipbook/server-go/internal/transport/http/middleware"
	"github.com/go-chi/chi/v5"
)

// Handlers bundles all HTTP handler groups injected into the router.
type Handlers struct {
	Health      *handler.HealthHandler
	Auth        *handler.AuthHandler
	Webhook     *handler.ClerkWebhookHandler
	WS          *handler.WorkspaceHandler
	Media       *handler.MediaHandler
	MediaVault  *handler.MediaVaultHandler
	Flipbook    *handler.FlipbookHandler
	Platform    *handler.PlatformHandler
	Privacy     *handler.PrivacyHandler
	Collections *handler.CollectionHandler
	Categories  *handler.CategoryHandler
	Sharing     *handler.SharingHandler
}

// NewRouter constructs the hardened chi router with middleware, probes, webhooks, v1 endpoints, and frontend API compatibility routes.
func NewRouter(cfg config.Config, log *slog.Logger, clerkClient *clerk.Client, h Handlers) http.Handler {
	r := chi.NewRouter()

	limiter := middleware.NewRateLimiter(120, time.Minute)
	publicSensitiveLimiter := middleware.NewRateLimiter(15, time.Minute)
	r.Use(middleware.RequestID)
	r.Use(middleware.Recoverer(log))
	r.Use(middleware.CORSSecurity(cfg.CORSAllowedOrigins, cfg.AppOrigin, cfg.Env))
	r.Use(middleware.GzipJSON)
	r.Use(middleware.OptionalClerkAuth(clerkClient))
	r.Use(middleware.AccessLogger(log))

	requireAuth := middleware.RequireClerkAuth(clerkClient, log)
	rateLimitSensitive := publicSensitiveLimiter.Middleware(log)
	handle := func(fn httpx.HandlerFunc) http.HandlerFunc { return httpx.Handle(log, fn) }

	r.NotFound(func(w http.ResponseWriter, req *http.Request) {
		httpx.WriteError(w, req, log, apperr.NotFound("The requested endpoint does not exist."))
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, req *http.Request) {
		httpx.WriteError(w, req, log, apperr.New(http.StatusMethodNotAllowed, apperr.CodeValidation, "HTTP method not allowed on this endpoint."))
	})

	// Probes
	r.Get("/healthz", handle(h.Health.Liveness))
	r.Head("/healthz", handle(h.Health.Liveness))
	r.Get("/readyz", handle(h.Health.Readiness))
	r.Head("/readyz", handle(h.Health.Readiness))
	r.Get("/api/health", handle(h.Health.GetHealth))
	r.Head("/api/health", handle(h.Health.GetHealth))
	r.Get("/api/plans", handle(h.Platform.GetPlans))
	r.With(rateLimitSensitive).Post("/api/security/verify-turnstile", handle(h.Platform.PostVerifyTurnstile))
	r.With(requireAuth).Get("/api/storage/status", handle(h.Health.GetStorageStatus))

	// Webhooks (raw body Svix / Razorpay verification)
	r.Post("/webhooks/clerk", handle(h.Webhook.Handle))
	r.Post("/api/webhooks/clerk", handle(h.Webhook.Handle))
	r.Post("/webhooks/razorpay", handle(h.Platform.PostRazorpayWebhook))
	r.Post("/api/webhooks/razorpay", handle(h.Platform.PostRazorpayWebhook))

	// Auth & Clerk OAuth
	r.With(requireAuth).Get("/api/auth/me", handle(h.Auth.GetMeAccess))
	r.With(requireAuth).Get("/api/auth/me/access", handle(h.Auth.GetMeAccess))
	r.With(requireAuth).Delete("/api/auth/account", handle(h.Auth.DeleteAccount))
	r.With(requireAuth).Get("/api/v1/auth/me", handle(h.Auth.GetMeAccess))
	r.With(requireAuth).Get("/api/v1/auth/oauth/{provider}", handle(h.Auth.GetOAuthConnection))

	// Privacy Data Exports (GDPR Async Pipeline)
	if h.Privacy != nil {
		r.Route("/api/privacy/exports", func(pr chi.Router) {
			pr.Use(requireAuth)
			pr.Use(limiter.Middleware(log))
			pr.Get("/", handle(h.Privacy.ListExports))
			pr.Post("/", handle(h.Privacy.RequestExport))
			pr.Get("/{exportId}", handle(h.Privacy.GetExport))
			pr.Get("/{exportId}/download", handle(h.Privacy.DownloadExport))
		})
	}
	if h.Webhook != nil {
		r.With(requireAuth).Get("/api/webhooks/dead-letters", handle(h.Webhook.ListDeadLetters))
	}

	// Admin-gated runtime profiling (net/http/pprof)
	r.Route("/debug/pprof", func(pr chi.Router) {
		pr.Use(requireAuth)
		pr.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				id, ok := clerk.IdentityFromContext(req.Context())
				if !ok || !slices.Contains(cfg.AdminUserIDs, id.ClerkUserID) {
					httpx.WriteError(w, req, log, apperr.Forbidden(apperr.CodeForbidden, "Admin privileges required."))
					return
				}
				next.ServeHTTP(w, req)
			})
		})
		pr.Get("/", pprof.Index)
		pr.Get("/cmdline", pprof.Cmdline)
		pr.Get("/profile", pprof.Profile)
		pr.Get("/symbol", pprof.Symbol)
		pr.Get("/trace", pprof.Trace)
		pr.Get("/{name}", pprof.Index)
	})

	// Direct-to-R2 Presigned Media API (v1)
	r.Route("/api/v1/media", func(mr chi.Router) {
		mr.Use(requireAuth)
		mr.Use(limiter.Middleware(log))
		mr.Post("/presign-upload", handle(h.Media.PresignUpload))
		mr.Post("/{mediaId}/confirm", handle(h.Media.ConfirmUpload))
		mr.Get("/{mediaId}/download", handle(h.Media.PresignDownload))
		mr.Delete("/{mediaId}", handle(h.Media.Delete))
	})

	// Dedicated Workspace Editor Media Vault (logos, backgrounds, audio, hotspots)
	if h.MediaVault != nil {
		r.Route("/api/media", func(mvr chi.Router) {
			mvr.Use(requireAuth)
			mvr.Use(limiter.Middleware(log))
			mvr.Get("/", handle(h.MediaVault.List))
			mvr.Post("/presign", handle(h.MediaVault.Presign))
			mvr.Post("/complete", handle(h.MediaVault.Complete))
			mvr.Delete("/{id}", handle(h.MediaVault.Delete))
		})
	}

	// Workspaces & Invitation Lifecycle
	r.With(rateLimitSensitive).Get("/api/invitations/preview", handle(h.WS.PreviewInvitation))
	r.With(rateLimitSensitive).Post("/api/invitations/decline", handle(h.WS.DeclineInvitation))
	r.With(requireAuth).Post("/api/invitations/accept", handle(h.WS.AcceptInvitation))

	r.Route("/api/workspaces", func(wr chi.Router) {
		wr.Use(requireAuth)
		wr.Use(limiter.Middleware(log))
		wr.Get("/", handle(h.WS.ListWorkspaces))
		wr.Post("/provision-billing", handle(h.WS.ProvisionBilling))
		wr.Get("/{workspaceId}/members", handle(h.WS.ListMembers))
		wr.Patch("/{workspaceId}/members/{memberId}", handle(h.WS.UpdateMemberRole))
		wr.Delete("/{workspaceId}/members/{memberId}", handle(h.WS.RemoveMember))
		wr.Post("/{workspaceId}/leave", handle(h.WS.LeaveWorkspace))
		wr.Post("/{workspaceId}/transfer-admin", handle(h.WS.TransferAdmin))
		wr.Get("/{workspaceId}/invitations", handle(h.WS.ListInvitations))
		wr.Post("/{workspaceId}/invitations", handle(h.WS.CreateInvitation))
		wr.Post("/{workspaceId}/invitations/{inviteId}/resend", handle(h.WS.ResendInvitation))
		wr.Delete("/{workspaceId}/invitations/{inviteId}", handle(h.WS.RevokeInvitation))
		wr.Get("/{workspaceId}/audit-logs", handle(h.WS.ListAuditLogs))
	})

	// Uploads & R2 Assets
	r.With(requireAuth).Post("/api/upload", handle(h.Flipbook.PostUpload))
	r.With(requireAuth).Post("/api/uploads/presign", handle(h.Flipbook.PostPresign))
	r.With(requireAuth).Post("/api/ebooks/uploads/presign", handle(h.Flipbook.PostEbookPresign))
	r.With(requireAuth).Post("/api/ebooks/uploads/complete", handle(h.Flipbook.PostEbookUploadComplete))
	r.With(requireAuth).Patch("/api/ebooks/{id}/organize", handle(h.Flipbook.PatchEbookOrganize))
	r.Get("/api/assets/r2/*", handle(h.Flipbook.GetR2Asset))
	r.With(requireAuth).Post("/api/flipbooks/{id}/enqueue", handle(h.Platform.PostEnqueue))
	r.With(requireAuth).Get("/api/jobs/{jobId}", handle(h.Platform.GetJobStatus))

	// Analytics
	r.With(rateLimitSensitive).Post("/api/analytics/ingest", handle(h.Platform.PostAnalyticsIngest))
	r.With(requireAuth).Post("/api/analytics/flush", handle(h.Platform.PostAnalyticsFlush))

	// Sharing
	r.Get("/api/shared/{shareToken}", handle(h.Platform.ResolveShare))
	r.Get("/api/read/{token}", handle(h.Platform.ResolveShare))
	r.With(rateLimitSensitive).Post("/api/shared/{shareToken}/unlock", handle(h.Platform.UnlockShare))
	r.With(rateLimitSensitive).Post("/api/read/{token}/verify-passcode", handle(h.Platform.UnlockShare))
	r.With(rateLimitSensitive).Post("/api/shared/{shareToken}/leads", handle(h.Flipbook.PostLead))
	r.With(rateLimitSensitive).Post("/api/shared/{shareToken}/reader-inputs", handle(h.Flipbook.PostReaderInput))
	r.With(requireAuth).Post("/api/ebooks/{id}/share", handle(h.Platform.CreateShareLink))
	r.With(requireAuth).Post("/api/share-links/{linkId}/revoke", handle(h.Platform.RevokeShareLink))

	// Developer API & Custom Domains & Billing
	r.Route("/api/developer", func(dr chi.Router) {
		dr.Use(requireAuth)
		dr.Get("/keys", handle(h.Platform.ListDeveloperKeys))
		dr.Post("/keys", handle(h.Platform.CreateDeveloperKey))
		dr.Delete("/keys/{keyId}", handle(h.Platform.DeleteDeveloperKey))
		dr.Get("/webhooks", handle(h.Platform.ListDeveloperWebhooks))
		dr.Post("/webhooks", handle(h.Platform.CreateDeveloperWebhook))
		dr.Delete("/webhooks/{webhookId}", handle(h.Platform.DeleteDeveloperWebhook))
	})
	r.Get("/api/custom-domains/resolve", handle(h.Platform.ResolveCustomDomain))
	r.With(requireAuth).Post("/api/custom-domains", handle(h.Platform.AddCustomDomain))
	r.With(requireAuth).Get("/api/custom-domains/{domain}/status", handle(h.Platform.GetCustomDomainStatus))
	r.With(requireAuth).Delete("/api/custom-domains/{domain}", handle(h.Platform.DeleteCustomDomain))
	r.Get("/api/billing/plans", handle(h.Platform.GetBillingPlans))
	r.With(requireAuth).Get("/api/billing/overview", handle(h.Platform.GetBillingOverview))
	r.With(requireAuth).Post("/api/billing/verify", handle(h.Platform.PostBillingVerify))

	if h.Collections != nil {
		r.Route("/api/collections", func(cr chi.Router) {
			cr.Use(requireAuth)
			cr.Get("/", handle(h.Collections.List))
			cr.Post("/", handle(h.Collections.Create))
			cr.Patch("/{id}", handle(h.Collections.Update))
			cr.Delete("/{id}", handle(h.Collections.Delete))
			cr.Post("/move-ebooks", handle(h.Collections.MoveEbooks))
		})
	}
	if h.Categories != nil {
		r.Route("/api/categories", func(catr chi.Router) {
			catr.Use(requireAuth)
			catr.Get("/", handle(h.Categories.List))
			catr.Post("/", handle(h.Categories.Create))
			catr.Patch("/{id}", handle(h.Categories.Update))
			catr.Delete("/{id}", handle(h.Categories.Delete))
		})
	}

	if h.Sharing != nil {
		r.With(rateLimitSensitive).Post("/api/public/shares/{token}/resolve", handle(h.Sharing.ResolvePost))
		r.Route("/api/shares", func(sr chi.Router) {
			sr.Get("/resolve/{token}", handle(h.Sharing.Resolve))
			sr.With(rateLimitSensitive).Post("/resolve/{token}/unlock", handle(h.Sharing.Unlock))
			sr.Group(func(pr chi.Router) {
				pr.Use(requireAuth)
				pr.Get("/", handle(h.Sharing.List))
				pr.Post("/", handle(h.Sharing.Create))
				pr.Patch("/{linkId}", handle(h.Sharing.Update))
				pr.Delete("/{linkId}", handle(h.Sharing.Revoke))
				pr.Post("/{linkId}/revoke", handle(h.Sharing.Revoke))
				pr.Post("/{linkId}/rotate", handle(h.Sharing.Rotate))
				pr.Post("/{linkId}/invites", handle(h.Sharing.AddInvite))
				pr.Delete("/{linkId}/invites/{email}", handle(h.Sharing.RemoveInvite))
			})
		})
	}

	// Flipbooks & Ebooks CRUD + Editor
	for _, prefix := range []string{"/api/flipbooks", "/api/ebooks"} {
		r.Route(prefix, func(sr chi.Router) {
			sr.Get("/", handle(h.Flipbook.List))
			sr.Get("/{id}", handle(h.Flipbook.Detail))
			sr.With(rateLimitSensitive).Post("/{id}/ai-summary", handle(h.Platform.PostAISummary))
			sr.With(rateLimitSensitive).Post("/{id}/ai-chat", handle(h.Platform.PostAIChat))
			sr.With(rateLimitSensitive).Post("/{id}/lead", handle(h.Flipbook.PostLead))
			sr.With(rateLimitSensitive).Post("/{id}/reader-inputs", handle(h.Flipbook.PostReaderInput))
			sr.Group(func(pr chi.Router) {
				pr.Use(requireAuth)
				pr.Get("/{id}/reader-state", handle(h.Flipbook.GetReaderState))
				pr.Put("/{id}/reader-state", handle(h.Flipbook.PutReaderState))
				pr.Post("/", handle(h.Flipbook.Create))
				pr.Post("/bulk-delete", handle(h.Flipbook.BulkDelete))
				pr.Put("/{id}", handle(h.Flipbook.Update))
				pr.Patch("/{id}", handle(h.Flipbook.Update))
				pr.Delete("/{id}", handle(h.Flipbook.Delete))
				pr.Post("/{id}/duplicate", handle(h.Flipbook.Duplicate))
				pr.Get("/{id}/editor", handle(h.Flipbook.GetEditor))
				pr.Patch("/{id}/editor-config", handle(h.Flipbook.PatchEditorConfig))
				pr.Patch("/{id}/style", handle(h.Flipbook.PatchStyle))
				pr.Patch("/{id}/publish-settings", handle(h.Flipbook.PatchPublishSettings))
				pr.Patch("/{id}/pages", handle(h.Flipbook.PatchPages))
				pr.Patch("/{id}/password", handle(h.Flipbook.PatchPassword))
				pr.Patch("/{id}/lead-form", handle(h.Flipbook.PatchLeadForm))
				pr.Get("/{id}/leads", handle(h.Flipbook.ListLeads))
				pr.Patch("/{id}/reader-input", handle(h.Flipbook.PatchReaderInput))
				pr.Get("/{id}/reader-inputs", handle(h.Flipbook.ListReaderInputs))
				pr.Post("/{id}/interactions", handle(h.Flipbook.CreateInteraction))
				pr.Patch("/{id}/interactions/{interactionId}", handle(h.Flipbook.UpdateInteraction))
				pr.Delete("/{id}/interactions/{interactionId}", handle(h.Flipbook.DeleteInteraction))
				pr.Get("/{id}/analytics", handle(h.Platform.GetFlipbookAnalytics))
				pr.Get("/{id}/share-links", handle(h.Platform.ListShareLinks))
				pr.Post("/{id}/share-links", handle(h.Platform.CreateShareLink))
				pr.Get("/{id}/grants", handle(h.Platform.ListGrants))
				pr.Post("/{id}/grants", handle(h.Platform.AddGrant))
				pr.Delete("/{id}/grants/{grantId}", handle(h.Platform.DeleteGrant))
				pr.Get("/{id}/custom-domains", handle(h.Platform.ListFlipbookCustomDomains))
			})
		})
	}

	rootHandler := func(w http.ResponseWriter, req *http.Request) {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"service": "flipverse-api",
			"status":  "ok",
			"health":  "/healthz",
			"ready":   "/readyz",
		})
	}
	r.Get("/", rootHandler)
	r.Head("/", rootHandler)

	return r
}
