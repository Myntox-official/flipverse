# Flipverse — Current Architecture Audit & Gap Analysis

> **Scope:** Ground-truth audit of `/Users/abby/Flipbook` against Heyzine's production scaling model and the target Flipverse multi-domain SaaS architecture (built for **all organizations and industries**: B2B startups, agencies, e-commerce/retail catalogs, publishers, enterprises, and institutions).

---

## 1. Executive Summary

The current repository is substantially beyond a basic prototype—it already includes a Cloudflare Edge Worker for social OpenGraph unfurling, S3 SigV4 signing for Cloudflare R2, Cloudflare for SaaS custom hostname APIs, Cloudflare Workers AI, Turnstile bot protection, lead capture gates, and an 8-migration Supabase + Clerk RBAC schema.

However, two core structural gaps prevent it from scaling to high-concurrency traffic (e.g., viral catalog launches, trade-show QR scans, or large enterprise rollouts) or large PDFs (50–100 MB):

1. **Split-Brain Persistence:** The Express backend (`server/src/db.ts`, `server/src/rbacStore.ts`, `server/src/customDomains.ts`) persists to **local JSON files** (`store.json`, `rbac-store.json`, `custom_domains.json`), while a separate **Supabase Postgres + Edge Functions** stack (`supabase/migrations/*`, `supabase/functions/*`) exists in parallel.
2. **Client-Side PDF Rasterization:** PDF-to-image conversion runs **in the user's browser** (`frontend/src/services/pdfService.ts` via `pdfjs-dist` + `<canvas>.toDataURL()`), rather than via an asynchronous server/worker queue.

---

## 2. Current Inventory (What Is Actually Built)

| Layer | Current Implementation | Key Files |
| :--- | :--- | :--- |
| **Frontend SPA** | React 18, TypeScript, Vite, Tailwind CSS, Clerk (`@clerk/react`), Supabase (`@supabase/supabase-js`) | `frontend/package.json`, `frontend/src/App.tsx`, `frontend/src/lib/supabase.ts` |
| **Edge Router** | Cloudflare Worker intercepting social bots on `/view/:id` for OG tags, proxying `/api/*` & `/uploads/*`, and applying CSP/security headers | `workers/edge-router.ts`, `wrangler.toml` |
| **PDF Ingestion** | Client-side `pdfjs-dist` rendering to JPEG data URLs (`scale: 1.5`) + text extraction; `request-upload-url` Edge Function for signed Supabase Storage uploads (100 MB cap, `%PDF-` magic-byte check) | `frontend/src/services/pdfService.ts`, `supabase/functions/request-upload-url/index.ts` |
| **Viewer & Physics** | `page-flip` + `framer-motion` in viewer; CSS `perspective`/`rotateY` + `PagePeelCorner` in landing demo; Web Audio API paper-whoosh synth | `frontend/src/components/FlipbookViewer/FlipbookViewer.tsx`, `frontend/src/components/InteractiveBook/InteractiveBook.tsx`, `frontend/src/services/soundEffects.ts` |
| **Object Storage** | Local `server/uploads/` + zero-dependency S3 SigV4 client for Cloudflare R2 (`uploadFile`, `uploadBase64Image`, `POST /api/flipbooks/:id/sync-r2`) | `server/src/storage.ts`, `server/src/server.ts` |
| **Database & Auth** | Express JSON stores (`store.json`, `rbac-store.json`) **and** 8 Supabase SQL migrations with Clerk text IDs, RLS policies, and RPCs | `server/src/db.ts`, `server/src/rbacStore.ts`, `supabase/migrations/001`–`008` |
| **RBAC & Sharing** | Flat roles (`student`/`reader`, `creator`, `admin`), share links (`flipbook_share_links`), user grants (`flipbook_access_grants`), hashed passcodes, Turnstile, audit logs | `server/src/rbacRoutes.ts`, `supabase/migrations/005`–`008`, `supabase/functions/verify-passcode/index.ts` |
| **Custom Domains** | Cloudflare for SaaS Custom Hostnames API client (`/zones/{zoneId}/custom_hostnames`), backed by local `custom_domains.json` | `server/src/customDomains.ts` |
| **AI Reader** | `AiDrawer` UI + Express endpoints calling Cloudflare Workers AI (`@cf/meta/llama-3-8b-instruct`) with stopword/frequency heuristic fallback | `frontend/src/components/FlipbookViewer/AiDrawer.tsx`, `server/src/aiService.ts` |
| **Analytics & Leads** | Direct `POST /api/flipbooks/:id/analytics`, `POST /api/flipbooks/:id/lead`, and `record-analytics` Edge Function writing per-event rows | `server/src/server.ts`, `supabase/functions/record-analytics/index.ts`, `frontend/src/components/Analytics/AnalyticsView.tsx` |

---

## 3. Critical Architectural Gaps

### 3.1 Split-Brain Backend (`store.json` vs. Supabase Postgres)
- `frontend/src/services/api.ts` talks to Express `/api/*` (`store.json`), while `frontend/src/services/rbacApi.ts` and `supabase/functions/*` target Supabase Postgres.
- Custom domain records live in `server/data/custom_domains.json` instead of Postgres.
- **Impact:** Data divergence, no horizontal scaling for Express, and inconsistent enforcement of quotas and permissions.

### 3.2 Browser-Bound PDF Processing & Full-Payload Loading
- `frontend/src/services/pdfService.ts` renders every PDF page on the client main thread and sends base64/page arrays to `POST /api/flipbooks`.
- `FlipbookViewer.tsx` iterates `flipbook.pages.map(...)` rather than fetching a compact manifest and lazy-loading `N-1, N, N+1`.
- **Impact:** Large PDFs (50+ MB, 200+ pages) freeze or crash browser tabs, and initial viewer load scales linearly with page count instead of staying under 1 second.

### 3.3 Flat RBAC (Missing Multi-Tenant Organizations & Workspaces)
- `server/src/types.ts` (`'student' | 'creator' | 'admin'`) and `supabase/migrations/005_rbac_roles_and_sharing_tables.sql` (`'reader' | 'creator' | 'admin'`) only model individual users, with a hardcoded `'student'` label in Express types.
- There is no `organizations` or `workspaces` table, no org-level seat limits, and no org-scoped R2 storage prefixes (`/{org_id}/{book_id}/`).

### 3.4 Keyword-Scoring AI Instead of Vector RAG
- `server/src/aiService.ts` ranks pages using word-frequency/stopword matching and passes text into `@cf/meta/llama-3-8b-instruct`.
- There are no vector embeddings (`pgvector` or Qdrant) or page-chunk tables populated during ingestion.
- **Impact:** Weak semantic recall on long product catalogs, technical manuals, investor decks, or policy handbooks.

### 3.5 CSS/DOM Page Flip Instead of 3D WebGL Physics
- `FlipbookViewer.tsx` uses `page-flip` and `InteractiveBook.tsx` uses CSS `perspective` / `rotateY`.
- Neither uses Three.js or WebGL shaders for hardware-accelerated 3D page-curl physics.

### 3.6 Synchronous Analytics Writes
- `FlipbookViewer.tsx` does not use `navigator.sendBeacon()`.
- Events are written synchronously one-by-one to `store.json` or `reader_analytics` without a queue/buffer or rollup aggregation.

### 3.7 Missing Developer API Keys, Webhooks & Domain-Locked Embeds
- No org-scoped REST API keys or webhook delivery (`flipbook.ready`, `lead.captured`).
- `workers/edge-router.ts` sets `frame-ancestors *` on `/embed/*` rather than enforcing per-book or per-organization allowed embed origins (e.g., customer portals, Shopify/Webflow sites, intranets, or LMSs).
