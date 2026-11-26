<div align="center">
  <img src="assets/flipverse-logo.svg" alt="Flipverse" width="320" />
</div>

# Flipverse Complete Technical Documentation

Authoritative architectural, schema, RBAC, Razorpay billing, testing, and operations specification for the **Flipverse** digital publishing platform.

---

## 1. System Topology & Repository Overview

![Flipverse Platform System Architecture](diagrams/flipverse-architecture.svg)

![Flipverse Repository Structure](diagrams/flipverse-repo-tree.svg)

Interactive Archify viewers (pan/zoom, animated traces, inspector cards):
- [System Architecture Interactive Viewer](diagrams/flipverse-architecture.html)
- [Repository Structure Tree Viewer](diagrams/flipverse-repo-tree.html)
- [Frontend SPA Tree Viewer](diagrams/flipverse-frontend-tree.html)
- [Backend API Architecture Viewer](diagrams/flipverse-backend-api.html)
- [PDF Ingestion & Edge Pipeline Viewer](diagrams/flipverse-pdf-pipeline.html)
- [RBAC & Billing Lifecycle Viewer](diagrams/flipverse-rbac-lifecycle.html)
- [Billing Upgrade & Share Access Sequence Viewer](diagrams/flipverse-billing-share.html)
- [PostgreSQL Schema ERD Viewer](diagrams/flipverse-database-erd.html)

### Runtime Components

| Component | Entry / Config | Responsibility |
| :--- | :--- | :--- |
| **Frontend SPA** | `frontend/src/App.tsx` | React 18 UI, 3D Flipbook Physics Studio, Split-View Editor, Workspace Dashboard, Billing & Pricing pages |
| **Backend API** | `server/src/server.ts` | REST endpoints, Clerk JWKS validation, RBAC enforcement, Razorpay billing orchestration, R2/disk upload handling |
| **Edge Worker** | `workers/edge-router.ts` (`wrangler.toml`) | Custom-domain resolution, social crawler OG metadata injection, per-tenant `frame-ancestors` CSP, zero-egress R2 asset delivery |
| **PDF Worker** | `worker-pdf/src/worker.ts` (`docker-compose.yml`) | Dockerized BullMQ consumer backed by Redis 7 and `sharp` for asynchronous PDF page rasterization and `manifest.json` generation |
| **Database Layer** | `supabase/migrations/001`–`022` | PostgreSQL schema, Row-Level Security, `pgvector` embeddings, atomic quota/billing RPCs, and `CHECK` constraints |

---

## 2. Authentication, RBAC & Billing Lifecycle

![Flipverse SaaS Plan Entitlements & Razorpay Billing Lifecycle](diagrams/flipverse-rbac-lifecycle.svg)

### Roles & Plans
Flipverse enforces exactly **3 plans** (`free`, `standard`, `enterprise`) and **3 platform/workspace roles** (`viewer`, `editor`, `admin`):

1. **`free` Plan (`viewer` only)**
   - Lifetime quota: `3` generated ebooks (`maxLifetimeEbooks = 3`).
   - Storage: `1024 MB` (`1 GB`).
   - Sharing: External `/s/:token` link and QR creation disabled (`dailyShareLimit = 0`, `ebook:share` denied).
2. **`standard` Plan (`viewer` or `editor`)**
   - Lifetime quota: Unlimited ebook generation (`maxLifetimeEbooks = null`).
   - Storage: `10240 MB` (`10 GB`).
   - Sharing: `200` share links created per UTC day; zero Flipverse watermark; custom logo, analytics, password protection enabled.
3. **`enterprise` Plan (`viewer`, `editor`, or `admin`)**
   - Lifetime quota: Unlimited ebook generation & unlimited daily shares.
   - Storage: `102400 MB` (`100 GB`).
   - Capabilities: All Standard features + lead capture, custom domains, developer API/webhooks, and Organization creation/member management (`org:create`, `org:manage_members`).

### Authoritative Database Constraints (`public.profiles`)
Defined in [017_rbac_plan_entitlements_overhaul.sql](../supabase/migrations/017_rbac_plan_entitlements_overhaul.sql) and [020_razorpay_subscriptions_and_billing.sql](../supabase/migrations/020_razorpay_subscriptions_and_billing.sql):
- `users_plan_check`: `plan_tier IN ('free', 'standard', 'enterprise')`
- `users_role_check`: `role IN ('viewer', 'editor', 'admin')`
- `users_free_role_only_viewer`: `plan_tier <> 'free' OR role = 'viewer'`
- `users_standard_no_admin`: `plan_tier <> 'standard' OR role IN ('viewer', 'editor')`
- `profiles_billing_status_check`: `billing_status IN ('free', 'created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed', 'expired', 'paused')`

> When manually promoting a profile row in SQL, always update `plan_tier`, `role`, and `billing_status` together (for example `plan_tier = 'standard', role = 'editor', billing_status = 'active'`).

---

## 3. Razorpay Subscriptions & Share Enforcement Sequence

![Flipverse Billing Upgrade & Share Access Sequence](diagrams/flipverse-billing-share.svg)

### Checkout & Webhook Verification Rules
- Client components (`PricingPage`, `PricingModal`, `BillingPage`) pass only `{ plan, interval }` (`standard | enterprise`, `month | year`).
- Server resolves allowlisted Razorpay Plan IDs from `RAZORPAY_PLAN_*` environment variables (`resolveRazorpayPlanId` in `server/src/config/plans.ts`).
- `POST /api/billing/verify` verifies `razorpay_payment_id` + `razorpay_subscription_id` + `razorpay_signature` via `HMAC-SHA256` against `RAZORPAY_KEY_SECRET`.
- `POST /api/webhooks/razorpay` validates `x-razorpay-signature` on the raw HTTP buffer against `RAZORPAY_WEBHOOK_SECRET`, deduplicates events via `razorpay_webhook_events`, and executes `sync_razorpay_subscription_entitlement` atomically.
- Payment failures (`halted` / `pending`) trigger read-only dunning UX (`BillingDunningBanner`) until payment recovery completes.

---

## 4. Supabase Schema & Migration Index

![Flipverse PostgreSQL Data Model (Supabase)](diagrams/flipverse-database-erd.svg)

| Migration | Scope |
| :--- | :--- |
| `001`–`004` | Clerk text user IDs, initial tables, RLS policies, column-level passcode hash protection, storage policies, security audit logs |
| `009`–`014` | Async `conversion_jobs` & manifests, multi-tenant organizations, `pgvector` `book_chunks`, analytics rollups, API keys/webhooks, idempotency indexes |
| `017`–`018` | Complete 3-tier RBAC overhaul, `CHECK` constraints, `protect_profile_billing_columns` trigger, atomic quota RPCs (`enforce_and_record_ebook_generation`, `enforce_and_record_share`, `get_user_access_summary`, `create_enterprise_organization`) |
| `019` | Editor Studio interactions, hotspots, lead forms, reader inputs, flipbook duplication RPC |
| `020`–`021` | `subscriptions`, `billing_payments`, `razorpay_webhook_events`, `billing_status` checks, dynamic `public.plans` catalog table, `upsert_clerk_user`, `sync_razorpay_subscription_entitlement` |
| `022` | Explicit `service_role` `GRANT ALL` across `public` schema tables, sequences, and functions + `SELECT` on `public.plans` for `anon, authenticated` |

---

## 5. Edge Delivery & Worker Pipeline

![Flipverse PDF Ingestion, Worker & Edge Delivery Pipeline](diagrams/flipverse-pdf-pipeline.svg)

### Cloudflare Edge Worker (`workers/edge-router.ts`)
- Detects social crawlers (`WhatsApp`, `Twitterbot`, `LinkedInBot`, `Slackbot`, `Discordbot`, etc.) and injects book title, description, and cover metadata for rich OpenGraph unfurls.
- Validates `/embed/:id` origins against `allowedEmbedOrigins` and injects dynamic `Content-Security-Policy: frame-ancestors` headers.
- Serves static SPA bundle (`ASSETS` binding) and zero-egress R2 objects (`FLIPBOOK_BUCKET` binding).

### Async PDF Worker (`docker-compose.yml` & `worker-pdf/`)
Launch Redis 7 and the BullMQ Sharp container alongside the API:
```bash
docker compose up -d
```
When `WORKER_ENQUEUE_URL` / `REDIS_URL` are configured, `POST /api/uploads/presign` and `POST /api/flipbooks/:id/enqueue` process heavy PDF rasterization outside the Express request lifecycle. Without Redis, Flipverse processes PDFs smoothly on the client (`pdfjs-dist`) and Express REST API (`Multer` + local disk or Cloudflare R2).

---

## 6. Frontend UX & Responsive Workspace

- **Homepage (`frontend/src/features/home/`):** Editorial Hero with interactive 3D spread preview (`HeroInteractivePreview`) and RBAC-gated PDF dropzone, live Public Showcase (`LiveShowcase`), asymmetric 2+3 Bento Features grid (`FeaturesSection`), interactive 3-step stepper (`HowItWorksSection`), Role Breakdown (`RoleBreakdownSection`), Live 3D Engine Preview (`FlipbookPreviewSection`), Dynamic Plans Matrix (`PricingSection`), Split-Card FAQ (`FaqSection`), and Footer.
- **Reveal Engine (`frontend/src/components/motion/`):** Synchronized container-level `IntersectionObserver` (`StaggerReveal` & `ScrollReveal`) with viewport-entry fallback checks, `cubic-bezier(0.16, 1, 0.3, 1)` GPU transitions, and automatic `prefers-reduced-motion` bypass.
- **Floating Workspace Shell:** Sticky top `Navbar` (with redesigned BrandLogo and role-aware Account Menu), collapsible floating `WorkspaceSidebar`, responsive grids/table, `BillingPage`, `PricingPage`, `InteractiveBookDemo`, and `AccountPrivacyPanel` (Clerk session controls, permission matrix visualizer, GDPR JSON export, and double-confirmed permanent deletion).

---

## 7. Troubleshooting

- **`403 permission denied for table profiles` (`42501`) on Supabase REST calls:**
  Run `supabase/migrations/022_grant_service_role_privileges.sql` in the Supabase SQL Editor so `service_role` has full table/sequence/function privileges across `public`.
- **`"supabase": "local-fallback"` in `GET /api/health`:**
  Verify `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` exist in `server/.env`. `server/src/config/loadEnv.ts` automatically loads `server/.env` on startup (skipped only during `NODE_ENV=test`).
- **Stale API returning `API route not found` on `http://localhost:5173/api/*`:**
  Rebuild and restart the process listening on port `3001`:
  ```bash
  rm -rf server/dist && npm run build && npm start
  ```
- **`Free` / `Viewer` override confusion in DB edits:**
  Ensure `plan_tier`, `role`, and `billing_status` satisfy the PostgreSQL check constraints (`'standard'` requires `role IN ('viewer', 'editor')` and `billing_status = 'active'`).

---

## 8. Build, Verification & Codebase Telemetry

Measured directly against the workspace source tree and clean production build/test executions:

| Metric / Verification Gate | Result | Scope & Measured Details |
| :--- | :--- | :--- |
| **Application Footprint** | Verified | `112` frontend TS/TSX modules · `67` server TS modules · `114` Express route handlers · `16` SQL migrations (`001`–`022`) · `6` Edge Functions · `8` Archify diagrams |
| **Production Build (`npm run build`)** | **PASS** (exit `0`) | Server `tsc` zero errors; Frontend `tsc && vite build` (`v8.3.8`) transforms `2831` modules in `706ms` (`index` `241.35 kB`, gzip `61.43 kB`) |
| **Workspace Test Runner (`npm test`)** | **PASS** (`9 / 9` suites) | `6 / 6` server suites (`verify`, `e2e`, `security`, `rbac_security_suite`, `phase1_2_3`, `org_rbac_invites`) + `3 / 3` frontend suites (`home_utils`, `security`, `lazy_window`) |
| **Standalone Module Suites** | **PASS** (`3` verified) | `razorpay_billing.test.ts`, `aiService.test.ts`, and `r2.test.ts` pass under `NODE_ENV=test` (`454` assertions across `14` total test files in `server/test` & `frontend/test`) |
