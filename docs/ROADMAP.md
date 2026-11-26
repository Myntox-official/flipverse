# Flipverse — Phased Scaling Roadmap

> **Objective:** Transition `/Users/abby/Flipbook` from its current split-brain JSON/client-rasterization architecture to a horizontally scalable, multi-tenant SaaS platform built for **all organizations and domains**.

---

## Phase 1 — Unify Persistence & Decouple PDF Conversion

**Goal:** Eliminate the Express JSON split-brain and move PDF processing off the user's browser.

- [ ] **Consolidate onto Supabase Postgres:** Retire `server/data/store.json`, `rbac-store.json`, and `custom_domains.json` in favor of Supabase Postgres (`supabase/migrations/*`) as the single source of truth.
- [ ] **Direct-to-R2 Presigned Uploads:** Update `supabase/functions/request-upload-url` (or API gateway) to issue presigned Cloudflare R2 PUT URLs using `server/src/storage.ts` SigV4 signing.
- [ ] **Async Worker Queue:** Introduce Redis + BullMQ and a stateless PDF worker (Poppler / MuPDF) that:
  - Generates `low/` and `high/` WebP page images + `cover.webp`
  - Extracts per-page text + coordinate maps
  - Writes compact `manifest.json` to R2
- [ ] **Lazy Viewer Loading:** Update `frontend/src/components/FlipbookViewer/FlipbookViewer.tsx` to fetch `manifest.json` and lazy-load only pages `N-1, N, N+1` instead of mapping all base64/full-book pages upfront.

**Exit Criteria:** A 50 MB / 200-page PDF uploads without freezing the browser, processes asynchronously, and opens in < 1s on mobile.

---

## Phase 2 — Universal Multi-Tenant Organizations & White-Labeling

**Goal:** Support any organization (startups, agencies, retail brands, enterprises, institutions) with isolated workspaces, universal RBAC, and custom domains.

- [ ] **Organizations & Workspaces Schema:** Add `organizations`, `workspaces`, `org_memberships` (`owner | admin | editor | viewer`), and `org_id` foreign keys + RLS policies across `flipbooks`, `hotspots`, `leads`, and `audit_logs` (replacing the hardcoded `'student'` role label).
- [ ] **Org-Scoped Storage:** Prefix all R2 keys with `/{org_id}/{book_id}/` and enforce org-level seat & storage quotas.
- [ ] **Flexible Access Modes:** Support **Instant No-Auth Share/QR Links**, **Lead-Capture Gates**, **Passcode**, and **Org SSO/SAML Restricted Books** via Clerk.
- [ ] **Database-Backed Custom Domains:** Persist `server/src/customDomains.ts` Cloudflare for SaaS records in Postgres linked to `organizations`, and route custom hostnames (`docs.startup.com`, `catalog.brand.io`) in `workers/edge-router.ts`.

**Exit Criteria:** Multiple organizations across any industry operate in strict isolation with custom branding, custom CNAME domains, and flexible access controls.

---

## Phase 3 — Moat Features (3D WebGL, Vector RAG, Analytics, API & Embeds)

**Goal:** Lock in competitive differentiation over Heyzine across all market verticals.

- [ ] **True 3D WebGL Physics:** Replace `page-flip` / CSS `rotateY` in `FlipbookViewer.tsx` with a hardware-accelerated Three.js WebGL page-curl renderer paired with `soundEffects.ts`.
- [ ] **AI-Native `pgvector` RAG:** Add `book_chunks` (`pgvector`) populated during Phase 1 worker ingestion; upgrade `server/src/aiService.ts` from keyword/stopword scoring to semantic vector retrieval with page citations.
- [ ] **High-Throughput Analytics:** Switch `FlipbookViewer.tsx` telemetry to `navigator.sendBeacon()` into a buffered ingestion endpoint + batch rollups (Tinybird / PostHog / batched Postgres RPC).
- [ ] **Developer API & Webhooks:** Add org-scoped API keys and signed webhooks (`flipbook.ready`, `lead.captured`, `analytics.milestone`) for CMS, CRM, and app automation.
- [ ] **Domain-Locked Embeds:** Replace `frame-ancestors *` on `/embed/` in `workers/edge-router.ts` with per-book/per-org `allowed_embed_origins` so any customer can lock embeds to their own site, portal, intranet, or LMS.
