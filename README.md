<div align="center">

<img src="docs/assets/flipverse-logo.svg" alt="Flipverse — 3D Interactive Publishing Platform" width="360" />

<h3>GPU-Accelerated 3D Interactive Flipbooks &amp; Multi-Tenant Digital Publishing SaaS</h3>

<p>
  Convert static PDFs into tactile 3D publications with acoustic page-curl synthesis, interactive hotspots, zero-login <code>/s/:token</code> share rooms, multi-tenant organizations, and <strong>Razorpay Subscriptions</strong> enforced by a <strong>Go 1.26</strong> API, <strong>Clerk Auth</strong>, <strong>Cloudflare R2</strong>, and <strong>Neon Serverless PostgreSQL</strong>.
</p>

<p>
  <a href="docs/DOCUMENTATION.md"><strong>Technical Handbook</strong></a> ·
  <a href="frontend/README.md">Frontend SPA</a> ·
  <a href="server-go/README.md">Go Backend API</a> ·
  <a href="#quality-build--test-metrics">Test &amp; Build Metrics</a>
</p>

<p>
  <strong>Interactive Archify Diagrams:</strong>
  <a href="docs/diagrams/flipverse-architecture.html">Architecture</a> ·
  <a href="docs/diagrams/flipverse-backend-api.html">Go Backend API</a> ·
  <a href="docs/diagrams/flipverse-pdf-pipeline.html">PDF Pipeline</a> ·
  <a href="docs/diagrams/flipverse-rbac-lifecycle.html">RBAC Lifecycle</a> ·
  <a href="docs/diagrams/flipverse-billing-share.html">Billing &amp; Share</a> ·
  <a href="docs/diagrams/flipverse-database-erd.html">Database ERD</a> ·
  <a href="docs/diagrams/flipverse-repo-tree.html">Repo Tree</a> ·
  <a href="docs/diagrams/flipverse-frontend-tree.html">Frontend Tree</a>
</p>

</div>

---

## Platform Overview

Flipverse is engineered as a full-stack multi-tenant publishing platform with strict cryptographic boundaries between browser rendering, Go REST API authorization, Neon PostgreSQL Row-Level Security (RLS), and Cloudflare R2 object delivery.

| Dimension | Production Specification |
| :--- | :--- |
| **Client Stack** | React 18, TypeScript 5.6, Vite 8.3, Tailwind CSS 3.4, Zustand 5, Framer Motion, PDF.js |
| **Go Backend API** | Go 1.26 (`server-go/cmd/api`), `chi/v5`, `validator/v10`, `pgx/v5`, RFC 9457 error envelopes, `ETag`/`If-Match` optimistic locking |
| **Identity & Access** | Clerk (`@clerk/react` + `clerk-sdk-go/v2`), RS256 JWKS (`go-jose/v4`), Svix webhooks + DLQ, 3-tier RBAC (`viewer`, `editor`, `admin`) |
| **Database & Branching** | Neon Serverless PostgreSQL (`pgvector`), `server-go/cmd/migrate` (`001`–`005` tracked in `schema_migrations`), `neon.ts` + GitHub PR branch CI |
| **Payments** | Razorpay Subscriptions, Standard Checkout Modal, raw-body `HMAC-SHA256` webhooks |
| **Edge & Async Media** | Cloudflare Workers (`workers/edge-router.ts`), Cloudflare R2 (`aws-sdk-go-v2`), Turnstile, Redis + BullMQ (`worker-pdf`) |

---

## System Architecture

![Flipverse Platform System Architecture](docs/diagrams/flipverse-architecture.svg)

*Interactive viewer: [Platform Architecture (Archify)](docs/diagrams/flipverse-architecture.html)*

### Go Backend API & Service Architecture

![Flipverse Go Backend API & Service Architecture](docs/diagrams/flipverse-backend-api.svg)

*Interactive viewer: [Go Backend API Architecture (Archify)](docs/diagrams/flipverse-backend-api.html)*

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

### 4. Workspace Dashboard, Analytics & Multi-Tenant Organizations
- **Workspace Shell:** Collapsible sidebar (`WorkspaceSidebar`), organization switcher (`OrgSwitcher`), multi-view catalog (`Compact Grid`, `Large Grid`, `Table`), multi-select bulk deletion, status tabs (`all | published | draft`), and real-time quota meters.
- **Enterprise Organizations & Invitations:** Multi-member workspaces (`workspaces`, `workspace_members`, `organization_invitations`) with single-admin governance, seat-limit concurrency enforcement, hashed invite tokens, `/invite/accept`, and audit logs.
- **Data Lifecycle & Resilience:** Soft-delete retention + background `CascadePurge` worker, async GDPR privacy exports (`privacy_exports`), and dead-letter webhook replay (`webhook_dead_letters`).

### 5. Live Razorpay Subscriptions & Plan Entitlements
- **Server-Driven Plan Catalog (`public.plans`):** Plan pricing, quotas, storage allowances, and Razorpay `plan_id` mappings hydrate directly from PostgreSQL.
- **Idempotent Billing Lifecycle:** Standard Razorpay Checkout modal + `HMAC-SHA256` verification (`/api/billing/verify` & `/api/webhooks/razorpay`) executing atomic workspace/profile plan updates.

---

## SaaS Plans & Roles

![Flipverse SaaS Plan Entitlements & Razorpay Billing Lifecycle](docs/diagrams/flipverse-rbac-lifecycle.svg)

*Interactive viewer: [RBAC Lifecycle (Archify)](docs/diagrams/flipverse-rbac-lifecycle.html)*

Plans (`free`, `standard`, `enterprise`) and workspace roles (`viewer`, `editor`, `admin`) are enforced by PostgreSQL `CHECK` constraints, RLS policies, and Go service authorization:

| Tier (`plan_tier`) | Workspace Scope | Monthly / Annual (USD) | Ebook Generation Limit | Daily Share Limit (UTC) | Cloud Storage Limit | Orgs & Custom Domains |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`free`** | Personal workspace | `$0` | `3` lifetime ebooks | `0` (sharing locked) | `1 GB` (`1024 MB`) | Disabled |
| **`standard`** | Personal workspace | `$19/mo` · `$15/yr` | Unlimited | `20` / day | `25 GB` (`25600 MB`) | Disabled |
| **`enterprise`** | Multi-member org | `$49/mo` · `$39/yr` | Unlimited | Unlimited | `250 GB` (`256000 MB`) | Enabled |

---

## PDF Ingestion, Worker & Edge Delivery Pipeline

![Flipverse PDF Ingestion, Worker & Edge Delivery Pipeline](docs/diagrams/flipverse-pdf-pipeline.svg)

*Interactive viewer: [PDF Pipeline Dataflow (Archify)](docs/diagrams/flipverse-pdf-pipeline.html)*

---

## Billing & Share Access Flow

![Flipverse Billing Upgrade & Share Access Sequence](docs/diagrams/flipverse-billing-share.svg)

*Interactive viewer: [Billing & Share Sequence (Archify)](docs/diagrams/flipverse-billing-share.html)*

---

## Neon PostgreSQL Data Model & Relations

![Flipverse Neon PostgreSQL Data Model](docs/diagrams/flipverse-database-erd.svg)

*Interactive viewer: [Neon Database ERD (Archify)](docs/diagrams/flipverse-database-erd.html)*

---

## Repository Structure

![Flipverse Repository Structure](docs/diagrams/flipverse-repo-tree.svg)

*Interactive viewers: [Repository Tree (Archify)](docs/diagrams/flipverse-repo-tree.html) · [Frontend Module Tree (Archify)](docs/diagrams/flipverse-frontend-tree.html)*

```text
Flipbook/
├── server-go/                 # Go 1.26 backend API, migrator, repositories, services & tests
│   ├── cmd/api/               # HTTP server entrypoint (port 3001 default)
│   ├── cmd/migrate/           # Advisory-locked SQL migrator (tracks public.schema_migrations)
│   ├── migrations/            # Forward-only Neon PostgreSQL + pgvector migrations (001–005)
│   └── internal/              # apperr, config, domain, platform (clerk, postgres, r2), repository, service, transport, worker
├── frontend/                  # React 18 + TypeScript + Vite 8 + Tailwind CSS SPA
├── worker-pdf/                # Node.js BullMQ + sharp + pg PDF processing worker
├── workers/                   # Cloudflare Workers edge router (edge-router.ts)
├── .github/workflows/         # Neon PR preview branching, migration & schema-diff CI
├── neon.ts                    # Neon branch & service policy config
├── docker-compose.yml         # Local Redis 7 + worker-pdf stack
└── package.json               # Root workspace build, start, dev & test scripts
```

- **Apps:** [frontend/README.md](frontend/README.md) (`React 18 + Vite 8 + Tailwind 3`) · [server-go/README.md](server-go/README.md) (`Go 1.26 + chi + pgx/v5`)
- **Infra & CI:** [workers/edge-router.ts](workers/edge-router.ts) · [worker-pdf/src/worker.ts](worker-pdf/src/worker.ts) · [server-go/migrations/](server-go/migrations) (`001`–`005`) · [neon-pr-branches.yml](.github/workflows/neon-pr-branches.yml)

---

## Quick Start

### 1. Install Dependencies
```bash
npm --prefix frontend install
npm --prefix worker-pdf install
cd server-go && go mod download
```

### 2. Configure Neon & Environment Variables
- **Neon CLI (`neon.ts`):** Run `neon deploy` (or `neon env pull`) to pull `DATABASE_URL` (pooled `-pooler`) and `DATABASE_URL_UNPOOLED` (direct) into root `.env.local`.
- **Backend (`server-go/.env`):** See [server-go/.env.example](server-go/.env.example) for `PORT`, `DATABASE_URL`, `DIRECT_DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `R2_*`, `CLOUDFLARE_*`, and `RAZORPAY_*`.
- **Frontend (`frontend/.env`):** See [frontend/.env.example](frontend/.env.example) for `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_APP_ORIGIN`, and optional `VITE_TURNSTILE_SITE_KEY` / `VITE_RAZORPAY_KEY_ID`.

### 3. Apply Neon PostgreSQL Migrations
```bash
cd server-go && go run ./cmd/migrate
```
Migrations `001`–`005` execute under a PostgreSQL advisory lock using `DIRECT_DATABASE_URL` (or `DATABASE_URL_UNPOOLED`) and record applied filenames in `public.schema_migrations`.

### 4. Development Mode
Run the Go API (`http://localhost:3001`) and Vite frontend (`http://localhost:5173`, proxying `/api` and `/uploads` to `:3001`) in two terminals:

```bash
npm run dev:server
npm run dev:frontend
```

### 5. Production Build & Start
```bash
npm run build
npm start
```
`npm run build` compiles `server-go/bin/api`, `server-go/bin/migrate`, and the `frontend/dist` bundle. `npm start` launches `./bin/api`, serving both the REST API and static frontend at **`http://localhost:3001`**.

### 6. Run Verification Suites
```bash
npm test
```
Runs `go test -race -count=1 ./...` in `server-go/` and all `10` frontend `jiti` suites in `frontend/`.

To run live Neon PostgreSQL integration checks against your configured database:
```bash
RUN_NEON_INTEGRATION=1 go test -C server-go -v -race ./internal/repository -run TestNeonEndToEnd
```

---

## Quality, Build & Test Metrics

| Target / Suite | Toolchain | Verified Result |
| :--- | :--- | :--- |
| **Root Build (`npm run build`)** | `go build` (`bin/api`, `bin/migrate`) + `tsc && vite build` (`v8.3.8`) | **PASS** — `2848` frontend modules transformed in `697ms` |
| **Go Backend (`go test -race -count=1 ./...`)** | Go 1.26 race detector | **PASS** — `clerk`, `r2`, `repository`, `service`, `transport/http`, `httpx` |
| **Live Neon Integration (`TestNeonEndToEnd`)** | `pgx/v5` against Neon `production` | **PASS** — profiles, workspaces, optimistic locking, privacy exports, cascade delete (`8.23s`) |
| **Frontend Tests (`npm --prefix frontend test`)** | `jiti` | **PASS** — `10 / 10` suites (`home_utils`, `security`, `lazy_window`, `dropdown`, `slider`, `editor_zoom`, `spread_layout`, `share_access`, `telemetry_charts`, `resilience_and_errors`) |
