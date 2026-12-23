# Flipbook Backend Migration Audit (`server-go` → `worker-api` on Cloudflare Workers)

> **Phase 0 Forensic Audit — No production code modified.**
> Target: Modular TypeScript API (`worker-api/`) on Cloudflare Workers using **Hono**, **Hyperdrive** (PostgreSQL, caching disabled for authenticated/write/RLS traffic), native **R2** bindings, **Workers KV**, **Rate Limiting**, and **Cron Triggers**. `worker-pdf/` remains a separate containerized service.

---

## Executive Summary & Critical Findings

1. **PostgreSQL stays the single source of truth via Hyperdrive.** All active `server-go/migrations/` (`001`–`016`) use Postgres-specific primitives (`set_config`, `pg_advisory_xact_lock`, `FOR UPDATE`, `jsonb`/`jsonb_agg`, `text[]`, `ILIKE`, `ANY($1::uuid[])`, `pg_column_size`, optimistic `version`).
2. **One active `supabase/functions/` dependency found in `frontend/`.**
   - `frontend/src/components/FlipbookViewer/FlipbookViewer.tsx` (lines 46, 785–796) imports `publicSupabase` and invokes **`verify-passcode`** whenever `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` are configured.
   - Its non-Supabase fallback (line 803) calls `POST /api/flipbooks/:id/verify-passcode`, **which does NOT exist in `server-go/internal/transport/http/router.go`**.
   - None of the other 5 Supabase Edge Functions (`clerk-webhook`, `delete-account`, `record-analytics`, `request-upload-url`, `resolve-share-link`) are called by `frontend/src/`.
3. **Frontend calls 9 routes that are NOT mounted in `server-go/router.go`** (legacy/missing endpoints documented below — must be reconciled or pruned before cutover).
4. **Heavy in-memory state in `server-go` CANNOT survive Cloudflare Workers' stateless isolates.**
   - `PlatformHandler` (`platform_routes.go`) stores `jobs`, `analytics`, `shareLinks`, `grants`, `apiKeys`, `webhooks`, `domains`, and `passcodeFailures` in process memory (`// ponytail: ...`).
   - `FlipbookHandler` (`flipbook_handler.go`) stores `leads`, `readerInputs`, `interactions`, `readerStates`, `pendingUploads`, and `publicListCache` in process memory.
   - `SharingHandler` (`sharing_handler.go`) stores passcode rate-limit failures in process memory.
   - `middleware/ratelimit.go` stores fixed-window rate limit buckets in process memory.
   - **All of these must move to PostgreSQL tables (primary data), KV/Durable Objects (ephemeral caches & pending uploads), or Cloudflare Rate Limiting API.**
5. **`server-go/data/rbac-store.json` and `server-go/data/store.json` are dead files** — zero imports or references anywhere in `server-go/`.
6. **`wrangler.toml` contains stale placeholder values** (`flipbook-storage` vs `flipverse` in `render.yaml`, `api.flipbook.app`, `pub-xxxxxxxxxxxxxxxx.r2.dev`, `"Heyzine Flipbook Maker"`, `compatibility_date = "2024-11-01"`).
7. **R2 key prefix drift between `server-go` and `worker-pdf`:** `server-go` purges/uploads under `flipbooks/{bookId}/...`, while `worker-pdf/src/worker.ts` writes converted assets under `{orgId || 'public'}/{bookId}/...`. Align before enabling Cron orphan/cascade cleanup in `worker-api`.

---

## 1. Frontend-to-Backend Route Map

### A. Active routes matched by `server-go`

| Frontend caller | Method & path | `server-go` handler | Notes |
| --- | --- | --- | --- |
| `services/api.ts` | `GET /api/ebooks` | `FlipbookHandler.List` | Also aliased at `/api/flipbooks` |
| `services/api.ts` | `GET /api/ebooks/:id` | `FlipbookHandler.Detail` | Returns `ETag: "vN"` |
| `services/api.ts` | `POST /api/ebooks` | `FlipbookHandler.Create` | Free quota lock (`pg_advisory_xact_lock`) |
| `services/api.ts` | `PUT /api/ebooks/:id` | `FlipbookHandler.Update` | Supports `If-Match` optimistic locking |
| `services/api.ts` | `DELETE /api/ebooks/:id` | `FlipbookHandler.Delete` | Soft delete + R2 prefix purge |
| `services/api.ts` | `POST /api/ebooks/bulk-delete` | `FlipbookHandler.BulkDelete` | Bulk soft delete + R2 prefix purge |
| `services/api.ts` | `POST /api/flipbooks/:id/duplicate` | `FlipbookHandler.Duplicate` | Quota preflight + copy |
| `services/api.ts` | `GET /api/ebooks/:id/editor` | `FlipbookHandler.GetEditor` | Editor payload |
| `services/api.ts` | `PATCH /api/ebooks/:id/style` | `FlipbookHandler.PatchStyle` | Style config |
| `services/api.ts` | `PATCH /api/ebooks/:id/editor-config` | `FlipbookHandler.PatchEditorConfig` | v2 editor config |
| `services/api.ts` | `PATCH /api/ebooks/:id/publish-settings` | `FlipbookHandler.PatchPublishSettings` | Lightweight update (no full `pages` rewrite) |
| `services/api.ts` | `PATCH /api/ebooks/:id/pages` | `FlipbookHandler.PatchPages` | Page manifest |
| `services/api.ts` | `PATCH /api/ebooks/:id/password` | `FlipbookHandler.PatchPassword` | Book passcode |
| `services/api.ts` | `PATCH /api/ebooks/:id/lead-form` | `FlipbookHandler.PatchLeadForm` | Lead form config |
| `services/api.ts` | `GET /api/ebooks/:id/leads` | `FlipbookHandler.ListLeads` | **In-memory map today** (`?format=csv` expected) |
| `services/api.ts` | `POST /api/flipbooks/:id/lead` | `FlipbookHandler.PostLead` | **In-memory map today** |
| `services/api.ts` | `POST /api/shared/:token/leads` | `FlipbookHandler.PostLead` | **In-memory map today** |
| `services/api.ts` | `PATCH /api/ebooks/:id/reader-input` | `FlipbookHandler.PatchReaderInput` | Reader input config |
| `services/api.ts` | `GET /api/ebooks/:id/reader-inputs` | `FlipbookHandler.ListReaderInputs` | **In-memory map today** |
| `services/api.ts` | `POST /api/flipbooks/:id/reader-inputs` | `FlipbookHandler.PostReaderInput` | **In-memory map today** |
| `services/api.ts` | `POST /api/shared/:token/reader-inputs` | `FlipbookHandler.PostReaderInput` | **In-memory map today** |
| `services/api.ts` | `POST /api/ebooks/:id/interactions` | `FlipbookHandler.CreateInteraction` | **In-memory map today** |
| `services/api.ts` | `PATCH /api/ebooks/:id/interactions/:iid` | `FlipbookHandler.UpdateInteraction` | **In-memory map today** |
| `services/api.ts` | `DELETE /api/ebooks/:id/interactions/:iid` | `FlipbookHandler.DeleteInteraction` | **In-memory map today** |
| `services/rbacApi.ts` | `GET / PUT /api/flipbooks/:id/reader-state` | `FlipbookHandler.{Get,Put}ReaderState` | **In-memory map today** |
| `services/api.ts` | `POST /api/uploads/presign` | `FlipbookHandler.PostPresign` | Presigned R2 PUT |
| `services/api.ts` | `POST /api/upload` | `FlipbookHandler.PostUpload` | Multipart upload fallback → R2 |
| `services/api.ts` | `POST /api/ebooks/uploads/presign` | `FlipbookHandler.PostEbookPresign` | Tracks `pendingUploads` in memory |
| `services/api.ts` | `POST /api/ebooks/uploads/complete` | `FlipbookHandler.PostEbookUploadComplete` | Verifies R2 HEAD/range + creates flipbook |
| `services/api.ts` | `PATCH /api/ebooks/:id/organize` | `FlipbookHandler.PatchEbookOrganize` | Title/collection/categories/cover/status |
| `services/api.ts` | `GET /api/media`, `POST /presign`, `POST /complete`, `DELETE /:id` | `MediaVaultHandler.*` | Backed by Postgres + R2 |
| `services/api.ts` | `GET / POST /api/collections`, `PATCH / DELETE /:id`, `POST /move-ebooks` | `CollectionHandler.*` | Backed by Postgres |
| `services/api.ts` | `GET / POST /api/categories`, `PATCH / DELETE /:id` | `CategoryHandler.*` | Backed by Postgres |
| `services/api.ts` | `POST /api/flipbooks/:id/enqueue`, `GET /api/jobs/:jobId` | `PlatformHandler.{PostEnqueue,GetJobStatus}` | **In-memory map today**; forwards to `WORKER_ENQUEUE_URL` |
| `services/api.ts` | `POST /api/analytics/ingest` | `PlatformHandler.PostAnalyticsIngest` | **In-memory buffer today** (via `sendBeacon` / fetch) |
| `services/api.ts` | `GET /api/flipbooks/:id/analytics` | `PlatformHandler.GetFlipbookAnalytics` | Returns `fb.ViewsCount` stub |
| `components/FlipbookViewer/AiDrawer.tsx` | `POST /api/flipbooks/:id/ai-summary`, `/ai-chat` | `PlatformHandler.{PostAISummary,PostAIChat}` | Calls Cloudflare Workers AI REST API (`@cf/meta/llama-3-8b-instruct`) |
| `services/rbacApi.ts` | `GET /api/auth/me`, `/api/auth/me/access` | `AuthHandler.GetMeAccess` | 3m in-memory snapshot cache |
| `features/auth/.../AccountPrivacyPanel.tsx` | `DELETE /api/auth/account` | `AuthHandler.DeleteAccount` | Deletes account + R2 keys |
| `services/api.ts` | `GET /api/plans` | `PlatformHandler.GetPlans` | Static JSON, `max-age=300` |
| `services/api.ts` | `GET /api/billing/plans`, `GET /overview`, `POST /verify` | `PlatformHandler.*` | Static plans; HMAC Razorpay verify |
| `services/api.ts` | `POST / GET /api/privacy/exports`, `GET /:id`, `GET /:id/download` | `PrivacyHandler.*` | Async goroutine + 50 MB RAM buffer |
| `pages/InviteAcceptPage.tsx` | `GET /api/invitations/preview`, `POST /accept`, `POST /decline` | `WorkspaceHandler.*` | Backed by Postgres |
| `services/api.ts` | `GET / POST /api/workspaces/:id/invitations`, `POST /:iid/resend`, `DELETE /:iid`, `POST /transfer-admin` | `WorkspaceHandler.*` | Backed by Postgres |
| `components/sharing/useResourceSharing.ts` | `GET / POST /api/shares`, `PATCH / DELETE /:id`, `POST /:id/rotate`, `POST /:id/invites`, `DELETE /:id/invites/:email` | `SharingHandler.*` | Backed by Postgres (`share_links` + daily quota) |
| `pages/ShareReaderPage.tsx` | `POST /api/public/shares/:token/resolve` | `SharingHandler.ResolvePost` | Backed by Postgres |
| `services/rbacApi.ts` | `GET /api/shared/:token`, `POST /unlock` | `PlatformHandler.{ResolveShare,UnlockShare}` | **In-memory `shareLinks` map** (read-through fallback to Postgres on `Resolve`) |
| `services/rbacApi.ts` | `GET /api/flipbooks/:id/share-links`, `POST /api/ebooks/:id/share`, `POST /api/share-links/:id/revoke` | `PlatformHandler.*` | **In-memory map today** |
| `services/rbacApi.ts` | `GET / POST /api/flipbooks/:id/grants`, `DELETE /:grantId` | `PlatformHandler.*` | **In-memory map today** |
| `services/api.ts` | `GET / POST /api/developer/keys`, `DELETE /:keyId` | `PlatformHandler.*` | **In-memory map today** |
| `services/api.ts` | `GET / POST /api/developer/webhooks`, `DELETE /:webhookId` | `PlatformHandler.*` | **In-memory map today** |
| `components/Editor/EditorStudio.tsx` | `GET /api/flipbooks/:id/custom-domains`, `POST /api/custom-domains`, `GET /:domain/status`, `DELETE /:domain` | `PlatformHandler.*` | **In-memory map today** |
| `stores/useEditorStore.ts` | `/api/assets/r2/*` | `FlipbookHandler.GetR2Asset` | Proxy/range-stream or presigned redirect |

### B. `supabase/functions/` Active Dependency Check

| Supabase function | Called by `frontend/`? | Equivalent in `server-go`? | Migration decision |
| --- | --- | --- | --- |
| `verify-passcode` | **YES** — `FlipbookViewer.tsx:786` (`publicSupabase.functions.invoke('verify-passcode')`) | **Partial** — `POST /api/read/{token}/verify-passcode` & `POST /api/shared/{token}/unlock` exist, but **NOT** `POST /api/flipbooks/{id}/verify-passcode` | **Port** `POST /api/flipbooks/:id/verify-passcode` (with Turnstile + scrypt/passcode verification + rate limit + signed unlock cookie) into `worker-api`, then remove `publicSupabase` call. |
| `record-analytics` | No (uses `/api/analytics/ingest`) | Yes (`PlatformHandler.PostAnalyticsIngest`) | Obsolete — retire with `supabase/functions/`. |
| `resolve-share-link` | No (uses `/api/public/shares/:token/resolve` & `/api/shared/:token`) | Yes (`SharingHandler.Resolve*` / `PlatformHandler.ResolveShare`) | Obsolete — retire (port any missing `access_grants`/`org_sso` checks if needed). |
| `request-upload-url` | No (uses `/api/uploads/presign` & `/api/ebooks/uploads/presign`) | Yes (`FlipbookHandler.PostPresign*`, `MediaHandler.PresignUpload`) | Obsolete — retire. |
| `delete-account` | No (uses `DELETE /api/auth/account`) | Yes (`AuthHandler.DeleteAccount`) | Obsolete — retire. |
| `clerk-webhook` | External webhook | Yes (`POST /webhooks/clerk`, `/api/webhooks/clerk`) | Obsolete once Clerk webhook points to `worker-api`. |

> Note on `_shared/turnstile.ts`: `frontend/src/components/Common/TurnstileWidget.tsx` loads Cloudflare Turnstile client-side and passes `turnstileToken` into `FlipbookViewer.tsx` (`verify-passcode`). `server-go` already has `POST /api/security/verify-turnstile` (`PlatformHandler.PostVerifyTurnstile`). Reuse a shared server-side Turnstile verifier helper in `worker-api`.

### C. Frontend calls NOT found in `server-go/router.go` (Drift to resolve in Phase 0/3)

- `POST /api/flipbooks/:id/verify-passcode` (`FlipbookViewer.tsx:803`)
- `POST /api/ebooks/:id/sync-r2` (`EditorStudio.tsx:453`)
- `POST /api/ebooks/:id/replace-pdf` (`services/api.ts:753`)
- `POST /api/ebooks/:id/assets` (`services/api.ts:822`)
- `POST /api/subscription/upgrade` (`services/api.ts:234`)
- `GET / POST /api/orgs`, `GET / POST /api/orgs/:id/members`, `PATCH / DELETE /api/orgs/:id/members/:uid`, `PATCH .../status`, `GET /api/orgs/:id/audit-logs` (`services/api.ts:322–414` — `server-go` uses `/api/workspaces/*`)
- `POST /api/billing/subscribe`, `POST /api/billing/change-plan`, `POST /api/billing/cancel` (`services/api.ts:878–924` — only `plans`, `overview`, `verify`, and webhook exist in `server-go`)

---

## 2. Dead Code & Divergence Verification

- **`server-go/data/rbac-store.json` & `server-go/data/store.json`**: Confirmed **unused** (zero references in `server-go/`). Safe to exclude from migration.
- **`supabase/migrations/` (`001`–`024`) vs `server-go/migrations/` (`001`–`016`)**:
  - `server-go/migrations/` (`001`–`016`) is the active Neon PostgreSQL schema.
  - Extra tables referenced by `worker-pdf` (`public.book_chunks` with `pgvector`, `public.conversion_jobs`) and `platform_routes.go` (`public.analytics_events`) come from the earlier Supabase migration lineage (`009_async_jobs_and_manifests.sql`, `011_pgvector_book_chunks.sql`, `012_analytics_rollups.sql`, `020_razorpay_subscriptions_and_billing.sql`, `021_dynamic_plans_and_auth_hardening.sql`). Verify these tables exist in Neon before Phase 3/4.
- **`server-go/internal/transport/http/middleware/compress.go`**: Drop — Cloudflare edge handles gzip/Brotli natively.
- **`server-go/internal/util/http_pool.go`**: Drop — Cloudflare `fetch` manages outbound pooling natively.
- **`/debug/pprof/*`**: Drop — Go runtime only (use Workers Observability / CPU profiling).

---

## 3. Complete `server-go` Route & Dependency Matrix

### Global Middleware Stack (`router.go`)
1. `RequestID` → generates/propagates `X-Request-ID`
2. `Recoverer` → catches panics, returns standardized 500 JSON envelope
3. `CORSSecurity` → strict origin allowlist (`CORS_ALLOWED_ORIGINS`, `APP_ORIGIN`, localhost in dev); headers `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, HSTS (prod), `Cache-Control: private, no-store` for auth/workspaces/billing/developer/privacy; exposes `ETag, X-Request-ID, Retry-After, X-RateLimit-*`
4. `GzipJSON` → dropped in Workers
5. `OptionalClerkAuth` → verifies Bearer / `__session` JWT via cached JWKS
6. `AccessLogger` → structured JSON log with `latency_ms`, `slow: true` (`>= 300ms`), `stage_*_ms`, `err`

### Rate Limiters
- Standard limiter: **120 req / 1 min** (per `u:{userId}` or `ip:{ip}`) — applied to `/api/privacy/exports/*`, `/api/v1/media/*`, `/api/media/*`, `/api/workspaces/*`.
- Sensitive public limiter: **15 req / 1 min** — applied to `/api/security/verify-turnstile`, `/api/invitations/{preview,decline}`, `/api/analytics/ingest`, `/api/shared/:token/{unlock,leads,reader-inputs}`, `/api/read/:token/verify-passcode`, `/api/public/shares/:token/resolve`, `/api/shares/resolve/:token/unlock`, `/api/{flipbooks,ebooks}/:id/{ai-summary,ai-chat,lead,reader-inputs}`.
- Passcode failure limiter: **5 failures / 15 min** per `ip|token` (in `PlatformHandler` & `SharingHandler`).
- **Workers replacement:** Cloudflare Rate Limiting binding (`env.RATE_LIMITER`) or KV/Durable Object counter for passcode brute-force lockouts (since isolates don't share memory).

### Route Inventory (`router.go`)

| Group | Routes (Method Path) | Auth | Postgres / R2 / State Notes |
| --- | --- | --- | --- |
| **Root & Probes** | `GET/HEAD /`, `/healthz`, `/readyz`, `/api/health`; `GET /api/plans`; `GET /api/storage/status` | Public (`/storage/status`: Auth) | `SELECT 1` + pool stats, R2 `HeadBucket` |
| **Security** | `POST /api/security/verify-turnstile` | Public + sensitive RL | Outbound POST to `challenges.cloudflare.com/turnstile/v0/siteverify` |
| **Webhooks** | `POST /webhooks/clerk`, `/api/webhooks/clerk`, `/webhooks/razorpay`, `/api/webhooks/razorpay`; `GET /api/webhooks/dead-letters` | Raw body Svix / HMAC (DLQ: Auth + Admin) | **Must read raw `await c.req.text()` before JSON parse**; Svix idempotency via `webhook_events` + `webhook_dead_letters` |
| **Auth** | `GET /api/auth/me`, `/api/auth/me/access`, `/api/v1/auth/me`, `/api/v1/auth/oauth/:provider`; `DELETE /api/auth/account` | Auth | 3m snapshot cache → KV/Cache API; `DeleteAccount` deletes R2 keys + DB row |
| **Privacy** | `GET / POST /api/privacy/exports`, `GET /:exportId`, `GET /:exportId/download` | Auth + std RL | **Memory risk:** currently builds full JSON in RAM + up to 50 MB download buffer + goroutine. **Stream directly to R2** via `ReadableStream` + return presigned/streamed R2 body. |
| **Media v1** | `POST /api/v1/media/presign-upload`, `POST /:mediaId/confirm`, `GET /:mediaId/download`, `DELETE /:mediaId` | Auth + std RL | `aws4fetch` presign PUT/GET, native R2 `head`/`delete` |
| **Media Vault** | `GET /api/media`, `POST /presign`, `POST /complete`, `DELETE /:id` | Auth + std RL | Postgres `media_assets` + R2 presign/head/delete |
| **Workspaces** | `GET /api/invitations/preview`, `POST /decline` (Public + sens RL); `POST /accept`; `GET /api/workspaces`, `POST /provision-billing`, `GET /:wid/members`, `PATCH/DELETE /:wid/members/:mid`, `POST /:wid/leave`, `POST /:wid/transfer-admin`, `GET/POST /:wid/invitations`, `POST /:wid/invitations/:iid/resend`, `DELETE /:wid/invitations/:iid`, `GET /:wid/audit-logs` | Auth + std RL | Uses `FOR UPDATE` (`workspace_repo.go:172`, migration `002`), RLS `set_config('app.current_user_id', ...)` |
| **Uploads & Assets** | `POST /api/upload`, `/api/uploads/presign`, `/api/ebooks/uploads/presign`, `/api/ebooks/uploads/complete`, `PATCH /api/ebooks/:id/organize`, `GET /api/assets/r2/*` | Auth (`GetR2Asset`: Public/Auth) | R2 native `put`/`get` (with HTTP Range) / `head` / `aws4fetch` presign; move `pendingUploads` map → KV (TTL 30m) |
| **Jobs & Analytics** | `POST /api/flipbooks/:id/enqueue`, `GET /api/jobs/:jobId`, `POST /api/analytics/ingest` (sens RL), `POST /api/analytics/flush` (Admin) | Auth (`ingest`: Public) | Forward enqueue to `WORKER_ENQUEUE_URL` (with SSRF validation); persist jobs & analytics to Postgres (or Cloudflare Queue for analytics) |
| **AI** | `POST /api/{flipbooks,ebooks}/:id/ai-summary`, `/ai-chat` | Optional Auth + sens RL | Can switch from REST API to native **Workers AI binding (`env.AI`)** |
| **Legacy Sharing** | `GET /api/shared/:token`, `/api/read/:token`, `POST /api/shared/:token/unlock`, `/api/read/:token/verify-passcode`, `POST /api/shared/:token/{leads,reader-inputs}`, `POST /api/ebooks/:id/share`, `POST /api/share-links/:linkId/revoke`, `GET/POST /api/flipbooks/:id/share-links`, `GET/POST /api/flipbooks/:id/grants`, `DELETE /:grantId` | Mixed | Move off `PlatformHandler` in-memory maps → unified `share_links` / `access_grants` tables; HMAC unlock cookie |
| **Unified Sharing** | `POST /api/public/shares/:token/resolve`, `GET /api/shares/resolve/:token`, `POST /api/shares/resolve/:token/unlock`, `GET/POST /api/shares`, `PATCH/DELETE /api/shares/:linkId`, `POST /:linkId/{revoke,rotate,invites}`, `DELETE /:linkId/invites/:email` | Mixed | Postgres `share_links` + atomic `share_daily_quotas` (200/day on Standard plan); constant-time scrypt/HMAC passcode check |
| **Collections** | `GET/POST /api/collections`, `PATCH/DELETE /:id`, `POST /move-ebooks` | Auth | Postgres `ANY($2::uuid[])` |
| **Categories** | `GET/POST /api/categories`, `PATCH/DELETE /:id` | Auth | Postgres `ANY($1::uuid[])` |
| **Developer & Domains** | `GET/POST /api/developer/keys`, `DELETE /:keyId`, `GET/POST /api/developer/webhooks`, `DELETE /:webhookId`, `GET /api/custom-domains/resolve`, `POST /api/custom-domains`, `GET /:domain/status`, `DELETE /:domain`, `GET /api/flipbooks/:id/custom-domains` | Auth (`resolve`: Public) | Currently in-memory; persist to Postgres. Strict SSRF URL validation on webhook URLs. |
| **Billing** | `GET /api/billing/plans` (Public), `GET /api/billing/overview`, `POST /api/billing/verify` | Auth | Reads `profiles` + `flipbooks`; HMAC-SHA256 Razorpay signature check |
| **Flipbooks / Ebooks** | Both `/api/flipbooks` and `/api/ebooks`: `GET /`, `GET /:id`, `POST /`, `POST /bulk-delete`, `PUT/PATCH /:id`, `DELETE /:id`, `POST /:id/duplicate`, `GET /:id/editor`, `PATCH /:id/{editor-config,style,publish-settings,pages,password,lead-form,reader-input}`, `GET/POST /:id/leads`, `GET/POST /:id/reader-inputs`, `POST /:id/interactions`, `PATCH/DELETE /:id/interactions/:iid`, `GET/PUT /:id/reader-state`, `GET /:id/analytics` | Mixed | `pg_advisory_xact_lock(hashtext(userId))` for free-plan 3-book cap; `version = $29` optimistic locking; `jsonb_agg`, `ILIKE`, `ANY($1::uuid[])`, `pg_column_size`; `BulkDelete` + `Delete` trigger R2 prefix deletion (watch 50/1000 subrequest/CPU limits for large prefixes — batch delete via R2 `delete(keys[])` or Queue) |

### Canonical Error Codes (`internal/apperr/codes.go`)
`AUTH_REQUIRED`, `AUTH_TOKEN_EXPIRED`, `AUTH_SESSION_REVOKED`, `AUTH_INVALID_SIGNATURE`, `FORBIDDEN_ROLE`, `FORBIDDEN_PLAN`, `FORBIDDEN_WORKSPACE_ACCESS`, `RESOURCE_NOT_FOUND`, `VALIDATION_ERROR`, `INVALID_JSON`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE`, `CSRF_MISMATCH`, `CONFLICT_STALE_VERSION`, `CONFLICT_DUPLICATE`, `IDEMPOTENCY_CONFLICT`, `RATE_LIMIT_EXCEEDED`, `QUOTA_FLIPBOOK_LIMIT_REACHED`, `QUOTA_STORAGE_EXCEEDED`, `QUOTA_SEAT_LIMIT_REACHED`, `ORG_BILLING_FROZEN`, `MEMBER_SUSPENDED`, `ACCOUNT_SUSPENDED`, `OAUTH_RECONNECT_REQUIRED`, `ADMIN_TRANSFER_REQUIRED`, `ALREADY_A_MEMBER`, `INVITE_ALREADY_PENDING`, `EMAIL_MISMATCH`, `INVALID_TOKEN`, `SEAT_LIMIT_BELOW_USAGE`, `BILLING_PAST_DUE`, `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`, `UPSTREAM_TIMEOUT`, `WEBHOOK_SIGNATURE_INVALID` (+ `CLIENT_CLOSED_REQUEST` in `errormap.go`, `INVALID_PASSCODE` in `sharing_repo.go`, `WEBHOOK_NOT_CONFIGURED` in `platform_routes.go`).

### Postgres Error Code Mapping (`internal/platform/postgres/errormap.go`)
- `23505` → `409 CONFLICT_DUPLICATE`
- `23503` → `400 VALIDATION_ERROR` (referenced record missing)
- `22P02` → `400 VALIDATION_ERROR` (invalid identifier format)
- `40001` → `409 CONFLICT_STALE_VERSION`
- `57014` → `504 UPSTREAM_TIMEOUT`
- `53300`, `08006`, `08001` → `503 SERVICE_UNAVAILABLE`
- `ErrNoRows` → `404 RESOURCE_NOT_FOUND`

### Key Workers Memory / CPU Risks
- **`PrivacyService.buildExport` & `DownloadPayload`**: Buffers full export JSON and up to 50 MB from R2 in RAM. Must stream to/from R2 on Workers (128 MB isolate limit).
- **`FlipbookHandler.PostUpload`**: Streams multipart upload to temp disk file in Go (`tmp`). On Workers (no writable filesystem), stream `request.body` / formData file stream directly into `env.R2_BUCKET.put(...)`.
- **`FlipbookHandler.BulkDelete` & `purgeFlipbookR2Objects`**: Uses `DeletePrefix` (list + batch delete). On Workers, use `bucket.list({ prefix })` + `bucket.delete(keys)` (batch up to 1000 keys) inside `ctx.waitUntil(...)` or offload large prefixes to a Queue/Cron.
- **Passcode hashing (`scrypt`)**: Verify CPU-time cost under Workers CPU limits (10 ms free / 30 ms+ paid) — consider PBKDF2-SHA256 via `crypto.subtle` for new hashes while keeping read-only compatibility for existing `scrypt$` hashes.

---

## 4. Background Jobs & Operational CLIs

### Background Workers → Cloudflare Cron Triggers (`scheduled()`)

| Go Worker | Schedule | Behavior |
| --- | --- | --- |
| `internal/worker/cascade_purge.go` | Every **1 hour** (`0 * * * *`) | Soft-delete retention = **30 days**. Permanently deletes up to 50 expired `flipbooks` (`RETURNING storage_path, r2_prefix`) and expired `privacy_exports`, then batch-deletes their R2 keys. |
| `internal/worker/r2_orphan_cleanup.go` | Every **15 min** (`*/15 * * * *`) | Finds up to 50 stale pending/deleted `media` rows older than **24 hours**, deletes R2 objects (concurrency limit 4), and marks rows deleted in Postgres. |

### Operational CLIs (`server-go/cmd/`) → `worker-api/scripts/` (NOT deployed to Workers)

| CLI | Purpose | Notes |
| --- | --- | --- |
| `cmd/migrate/main.go` | Runs `migrations/*.sql` sequentially under `pg_advisory_lock(749201847)` via `DIRECT_DATABASE_URL`, tracking `public.schema_migrations`. | Keep SQL files as single source of truth. Run via Node script in CI/CD. |
| `cmd/migrate-r2/main.go` | One-off CLI (`--dry-run` default, `--execute`, `--source-dir ./uploads`) uploading legacy local `/uploads/` files to R2 under `flipbooks/{id}/{source\|cover}/{uuid}{ext}` and updating `storage_path`/`thumbnail_url`. | Only needed if legacy local files still exist. |
| `cmd/reconcile-clerk/main.go` | One-off CLI (`--dry-run` default, `--execute`) paginating Clerk `/v1/users?limit=100&offset=N`, upserting profiles + personal workspaces, and reporting `orphaned_in_neon`. | Port to Node script for periodic ops runs. |

---

## 5. Exact Environment Variables & Cloudflare Bindings (`wrangler.toml`)

### Cloudflare Bindings (non-secret)
- `HYPERDRIVE`: PostgreSQL Hyperdrive binding (**caching DISABLED** for authenticated/write/RLS safety)
- `R2_BUCKET`: Native R2 bucket binding (confirm exact prod bucket name: `render.yaml` uses `flipverse`, `wrangler.toml` currently says `flipbook-storage`)
- `CACHE_KV`: Workers KV namespace (public flipbook list/detail cache, share resolution cache, pending uploads TTL, passcode brute-force counters)
- `API_WORKER`: Service Binding from `workers/edge-router.ts` → `worker-api`
- `RATE_LIMITER_STD` (120/60s) & `RATE_LIMITER_SENSITIVE` (15/60s) — Cloudflare Rate Limiting bindings (or KV/DO)
- `AI` (optional): Native Workers AI binding (replaces REST call to `api.cloudflare.com/.../ai/run`)
- Cron Triggers: `*/15 * * * *` (`r2OrphanCleanup`) and `0 * * * *` (`cascadePurge`)

### Plaintext `[vars]`
- `NODE_ENV` (`production` / `staging` / `development`)
- `CORS_ALLOWED_ORIGINS` (CSV, e.g. `https://flipverse-books.vercel.app`)
- `APP_ORIGIN` (`VITE_APP_ORIGIN`)
- `CLERK_ISSUER_URL` / `CLERK_JWKS_URL` / `CLERK_AUTHORIZED_PARTIES`
- `ADMIN_USER_IDS` (CSV)
- `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_REGION` (`auto`), `R2_PUBLIC_BASE_URL`
- `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`
- `RAZORPAY_KEY_ID`
- `WORKER_ENQUEUE_URL`

### Encrypted Secrets (`wrangler secret put`)
- `CLERK_SECRET_KEY`
- `CLERK_WEBHOOK_SIGNING_SECRET`
- `R2_ACCESS_KEY_ID` & `R2_SECRET_ACCESS_KEY` *(required strictly for `aws4fetch` S3v4 presigned browser uploads/downloads)*
- `CLOUDFLARE_API_TOKEN` *(only if keeping REST calls for custom domains / AI)*
- `TURNSTILE_SECRET_KEY`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `ASSET_SIGNING_SECRET`
- `SHARE_COOKIE_SECRET`
- `WORKER_SHARED_SECRET`
- *(CLI-only, never in Worker secrets)*: `DATABASE_URL`, `DIRECT_DATABASE_URL`

---

## Questions to Confirm Before Phase 1
1. **R2 bucket name:** Is production `flipverse` (per `render.yaml`) or `flipbook-storage-prod` (per `wrangler.toml`)?
2. **`verify-passcode` & missing frontend routes:** Should Phase 3 add `POST /api/flipbooks/:id/verify-passcode` to replace `supabase/functions/verify-passcode`, and which of the unmounted routes (`sync-r2`, `replace-pdf`, `ebooks/:id/assets`, `billing/{subscribe,change-plan,cancel}`, `/api/orgs/*`, `subscription/upgrade`) are still needed?
3. **`worker-pdf` R2 key prefix:** Align `worker-pdf` (`{orgId}/{bookId}/...`) with `server-go` (`flipbooks/{bookId}/...`) or handle both prefixes during cleanup?
4. **In-memory `PlatformHandler` / `FlipbookHandler` maps:** Confirm persisting `leads`, `reader_inputs`, `interactions`, `reader_states`, `developer_keys`, `developer_webhooks`, `custom_domains`, `jobs`, and `analytics_events` to Neon Postgres tables (versus dropping unused stubs).
