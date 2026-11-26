<div align="center">

<img src="docs/assets/flipverse-logo.svg" alt="Flipverse — 3D Interactive Publishing Platform" width="360" />

<h3>GPU-Accelerated 3D Interactive Flipbooks &amp; Multi-Tenant Digital Publishing SaaS</h3>

<p>
  Convert static PDFs into tactile 3D publications with acoustic page-curl synthesis, interactive hotspots, zero-login <code>/s/:token</code> share rooms, enterprise organizations, and live <strong>Razorpay Subscriptions</strong> enforced by <strong>Clerk Auth</strong> and <strong>Supabase PostgreSQL</strong>.
</p>

<p>
  <a href="docs/DOCUMENTATION.md"><strong>Technical Handbook</strong></a> ·
  <a href="frontend/README.md">Frontend SPA</a> ·
  <a href="server/README.md">Backend API</a> ·
  <a href="#quality-build--test-metrics">Test &amp; Build Metrics</a>
</p>

<p>
  <strong>Interactive Archify Diagrams:</strong>
  <a href="docs/diagrams/flipverse-architecture.html">Architecture</a> ·
  <a href="docs/diagrams/flipverse-pdf-pipeline.html">PDF Pipeline</a> ·
  <a href="docs/diagrams/flipverse-rbac-lifecycle.html">RBAC Lifecycle</a> ·
  <a href="docs/diagrams/flipverse-billing-share.html">Billing &amp; Share</a> ·
  <a href="docs/diagrams/flipverse-database-erd.html">Database ERD</a> ·
  <a href="docs/diagrams/flipverse-repo-tree.html">Repo Tree</a> ·
  <a href="docs/diagrams/flipverse-frontend-tree.html">Frontend Tree</a> ·
  <a href="docs/diagrams/flipverse-backend-api.html">Backend API</a>
</p>

</div>

---

## Platform Overview

Flipverse is engineered as a full-stack multi-tenant publishing platform with strict cryptographic boundaries between browser rendering, REST API authorization, PostgreSQL Row-Level Security, and edge asset delivery.

| Dimension | Production Specification |
| :--- | :--- |
| **Client Stack** | React 18, TypeScript 5.6, Vite 8.3, Tailwind CSS 3.4, Zustand 5, Framer Motion 14, PDF.js |
| **API & Policy Engine** | Node.js, Express 4.21 (`114` HTTP endpoints), Zod 4 schema validation, Helmet 8, Express Rate Limit |
| **Identity & Access** | Clerk `@clerk/react`, RS256 JWKS verification, Svix webhooks, 3-tier RBAC (`viewer`, `editor`, `admin`) |
| **Persistence & AI** | Supabase PostgreSQL (`16` migrations `001`–`022`), RLS, `pgvector` (`book_chunks`), `6` Edge Functions |
| **Payments** | Razorpay Subscriptions SDK (`^2.9.8`), Standard Checkout Modal, raw-body `HMAC-SHA256` webhooks |
| **Edge & Async Media** | Cloudflare Workers (`workers/edge-router.ts`), Cloudflare R2, Turnstile, Redis 7 + BullMQ (`worker-pdf`) |

---

## System Architecture

![Flipverse Platform System Architecture](docs/diagrams/flipverse-architecture.svg)

*Generated and validated with Archify (`showcase` profile) against the Flipverse codebase.*

---

## Key Platform Capabilities

### 1. Tactile 3D Flipbook Reader & Physics Studio
- **Dual-Page & Responsive Spreads:** Dual-page spread rendering on desktop with adaptive single-page swipe navigation on mobile, customizable `Magazine`, `Hardcover Book`, and `Pocket` presets, configurable drop shadow lighting, and spring physics (`Stiffness` / `Damping`).
- **Retina PDF Ingestion (`pdfjs-dist`):** High-DPI page rasterization with progress tracking (`usePdfUpload`) and optional async BullMQ queue offloading (`worker-pdf` + `sharp`).
- **Web Audio Paper Acoustics:** Procedural bandpass-filtered noise synthesis (`AudioContext`) producing natural page-flip sounds with zero external audio downloads.
- **Reader Drawer & Controls:** Fullscreen mode (`F`), keyboard navigation (`ArrowLeft` / `ArrowRight` / `Esc`), thumbnail grid drawer, searchable vector text, and zoom/pan.

### 2. Split-View Customization Studio (`EditorStudio`)
- **Look & Feel Controls:** Page-turn transition styles (`Magazine`, `Book`, `Slider`), solid/gradient/image background textures, hardcover spine thickness, reading direction (`LTR` / `RTL`), and custom logo branding URLs.
- **Interactive Hotspots (`flipbook_interactions`):** Embed clickable external links, internal page jumps, image galleries, video modals, narrated audio clips, and contextual overlays.
- **Zero-Watermark Publishing:** Automatic Flipverse watermark removal on `Standard` and `Enterprise` tiers.

### 3. Zero-Login Share Room (`/s/:token`) & Access Governance
- **Public & Protected Links:** Issue scannable vector SVG/PNG QR codes and short `/s/:token` links where visitors open flipbooks without creating an account.
- **Granular Access Controls:** Enforce cryptographic passcode gates (salted hashes verified server-side, never returned in public payloads), link expiration timestamps, maximum view caps, lead-capture gates (`flipbook_leads`), download/print locks, instant revocation, and per-origin `frame-ancestors` embed restrictions.

### 4. Workspace Dashboard, Analytics & Organizations
- **Workspace Shell:** Collapsible floating sidebar rail (`WorkspaceSidebar`), organization switcher (`OrgSwitcher`), multi-view catalog (`Compact Grid`, `Large Grid`, `Table`), multi-select bulk deletion, status tabs (`all | published | draft`), and real-time quota meters.
- **Telemetry & Analytics:** View totals, active share links, page-level read depth, and device distribution via `navigator.sendBeacon()` / batched ingestion.
- **Enterprise Organizations & Developer API:** Multi-member workspaces (`org_id` isolation, member invites, single-admin governance, audit logs), scoped API keys (`/api/v1/*`), custom domains, and outbound signed webhooks.

### 5. Live Razorpay Subscriptions & RBAC Entitlements
- **Server-Driven Plan Catalog (`public.plans`):** Plan pricing, quotas, storage allowances, and Razorpay `plan_id` mappings hydrate directly from PostgreSQL.
- **Idempotent Billing Lifecycle:** Standard Razorpay Checkout modal (`UPI AutoPay`, domestic/international cards, netbanking) + `HMAC-SHA256` signature verification (`/api/billing/verify` & `/api/webhooks/razorpay`) executing atomic subscription transitions via `sync_razorpay_subscription_entitlement`.

---

## SaaS Plans, Quotas & RBAC Lifecycle

![Flipverse SaaS Plan Entitlements & Razorpay Billing Lifecycle](docs/diagrams/flipverse-rbac-lifecycle.svg)

Plans and roles are strictly enforced by PostgreSQL `CHECK` constraints (`users_plan_check`, `users_role_check`, `users_free_role_only_viewer`, `users_standard_no_admin`, `profiles_billing_status_check`) and server middleware:

| Tier (`plan_tier`) | Default / Allowed Roles | Monthly / Annual (USD Config) | Monthly / Annual (INR Catalog) | Ebook Generation Limit | Daily Share Limit (UTC) | Cloud Storage Limit | Orgs & Custom Domains |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`free`** | `viewer` only | `$0` | `₹0` | `3` lifetime ebooks | `0` (sharing locked) | `1 GB` (`1024 MB`) | Disabled |
| **`standard`** | `viewer`, `editor` | `$12/mo` · `$99/yr` | `₹999/mo` · `₹9,590/yr` | Unlimited | `200` / day | `10 GB` (`10240 MB`) | Disabled |
| **`enterprise`** | `viewer`, `editor`, `admin` | `$49/mo` · `$399/yr` | `₹3,999/mo` · `₹38,390/yr` | Unlimited | Unlimited | `100 GB` (`102400 MB`) | Enabled |

---

## PDF Ingestion, Worker & Edge Delivery Pipeline

![Flipverse PDF Ingestion, Worker & Edge Delivery Pipeline](docs/diagrams/flipverse-pdf-pipeline.svg)

---

## Billing & Share Access Flow

![Flipverse Billing Upgrade & Share Access Sequence](docs/diagrams/flipverse-billing-share.svg)

---

## PostgreSQL Data Model & Relations

![Flipverse PostgreSQL Data Model (Supabase)](docs/diagrams/flipverse-database-erd.svg)

---

## Repository Structure

![Flipverse Repository Structure](docs/diagrams/flipverse-repo-tree.svg)

- **Root:** `package.json` (workspace scripts), `docker-compose.yml` (Redis 7 + `worker-pdf`), `wrangler.toml` (Cloudflare Workers & R2)
- **Apps:** [frontend/](frontend/README.md) (`React 18 + Vite 8 + Tailwind 3`) · [server/](server/README.md) (`Express 4 + TypeScript + Zod`)
- **Workers & Infra:** [workers/edge-router.ts](workers/edge-router.ts) · [worker-pdf/](worker-pdf/src/worker.ts) · [supabase/migrations/](supabase/migrations) (`001`–`022`) · [docs/](docs/DOCUMENTATION.md)

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, TypeScript 5.6, Vite 8.3, Tailwind CSS 3.4, Zustand 5, Framer Motion 14, Lucide Icons, `pdfjs-dist`, `qrcode` |
| **Auth & Identity** | `@clerk/react`, Clerk RS256 JWKS verification, Svix Clerk webhooks (`/api/webhooks/clerk`) |
| **Backend API** | Node.js, Express 4.21, Zod 4, Helmet 8, Express Rate Limit, Multer 2.5, `dotenv` |
| **Database & Vector** | Supabase PostgreSQL, Row-Level Security (RLS), `pgvector` (`book_chunks`), PostgREST & SQL RPCs |
| **Payments** | `razorpay` Node SDK (`^2.9.8`), Standard Checkout Modal, `HMAC-SHA256` Webhook verification |
| **Edge & Workers** | Cloudflare Workers (`workers/edge-router.ts`), Cloudflare R2, Cloudflare Turnstile, Redis + BullMQ (`worker-pdf`) + `sharp` |

---

## Quick Start

### 1. Install Dependencies
```bash
npm --prefix server install
npm --prefix frontend install
```

### 2. Configure Environment Variables
- **Frontend (`frontend/.env`):** Set `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_ORIGIN`, and `VITE_RAZORPAY_KEY_ID` (public key ID only).
- **Backend (`server/.env`):** See [server/.env.example](server/.env.example) for `PORT`, `CLERK_SECRET_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_*`, and optional `R2_*` / `CLOUDFLARE_*` variables.

> **Important:** Apply all migrations in [supabase/migrations/](supabase/migrations) in order (`001` through `022`). Migration `022_grant_service_role_privileges.sql` ensures `service_role` retains `SELECT/INSERT/UPDATE/DELETE/EXECUTE` access across `public` tables and functions.

### 3. Development Mode
Run backend API (`http://localhost:3001`) and frontend dev server (`http://localhost:5173`, proxying `/api` and `/uploads` to `:3001`) in two terminals:

```bash
npm run dev:server
npm run dev:frontend
```

### 4. Production Build & Start
```bash
npm run build
npm start
```
The compiled Express server serves the API and static `frontend/dist` bundle at **`http://localhost:3001`**.

### 5. Run Verification Suites
```bash
npm test
```
Executes the 9 core workspace suites sequentially (6 server API/RBAC/security/organization suites + 3 frontend utility/security suites).

---

## Quality, Build & Test Metrics

All metrics below are directly measured against the repository build and automated verification runs:

### Codebase Footprint

| Subsystem | Verified Count | Scope |
| :--- | :--- | :--- |
| **Frontend Source** | `112` files (`.ts` / `.tsx`) | SPA routes, 3D reader/physics studio, floating workspace dashboard, billing & auth |
| **Backend API Source** | `67` files (`.ts`) · `114` endpoints | Express routers, Clerk JWKS middleware, RBAC engine, Razorpay billing & webhooks |
| **Database & Edge** | `16` SQL migrations (`001`–`022`) · `6` Edge functions | Schema, RLS, RBAC `CHECK` constraints, billing RPCs, `pgvector` RAG search |
| **Archify Documentation** | `8` interactive HTML + `8` static SVGs | Verified via automated `validate`, `deliver`, `check`, and `browser-check` gates |
| **Test Codebase** | `14` test files (`454` assertions total) | `11` backend suites (`403` assertions) + `3` frontend suites (`51` assertions) |

### Production Build Telemetry (`npm run build`)

| Target | Toolchain | Verified Result | Key Output Metrics |
| :--- | :--- | :--- | :--- |
| **Server API** | `tsc` | **Pass** (exit `0`) | Compiled ESM output emitted to `server/dist/` |
| **Frontend SPA** | `tsc && vite build` (`v8.3.8`) | **Pass** (`706ms`) | `2831` modules transformed · `index.html` (`2.32 kB`) · core bundle `241.35 kB` (`61.43 kB` gzip) · chunked vendor splits (`vendor-pdf`, `vendor-clerk`, `vendor-supabase`, `vendor-motion`) |

### Automated Test Execution Matrix

| Command / Suite | Scope Covered | Latest Run Result |
| :--- | :--- | :--- |
| `npm test` (Server `6 / 6`) | `verify.ts`, `e2e.test.ts`, `security.test.ts`, `rbac_security_suite.test.ts`, `phase1_2_3.test.ts`, `org_rbac_invites.test.ts` | **PASS** — All `6 / 6` workspace suites exited `0` |
| `npm test` (Frontend `3 / 3`) | `home_utils.test.ts`, `security.test.ts`, `lazy_window.test.ts` | **PASS** — All `3 / 3` suites exited `0` (XSS, URL & magic-byte checks, lazy page windowing) |
| `server/test/razorpay_billing.test.ts` | Subscription checkout contracts, webhook signature checks & RBAC sync | **PASS** (standalone `NODE_ENV=test` run) |
| `server/test/aiService.test.ts` | Context parsing, executive summaries & page-cited Q&A responses | **PASS** (`5 / 5` scenarios passed in standalone run) |
| `server/test/r2.test.ts` | AWS SigV4 derivation, signed R2 PUT/GET/DELETE & local fallback | **PASS** (all 4 phases passed 100% in standalone run) |

> **Environment Note:** Standalone module tests for Cloudflare Custom Domains (`customDomains.test.ts`) and Turnstile warning interception (`turnstile.test.ts`) require Cloudflare API credentials (`CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`) or Turnstile logger configuration and are excluded from the default `npm test` script.
