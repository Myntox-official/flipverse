# Flipverse — 3D Interactive Flipbook & Digital Publishing SaaS Platform

Flipverse transforms static PDFs into tactile, GPU-accelerated **3D interactive flipbooks** featuring acoustic page curl synthesis, interactive page hotspots, zero-login `/s/:token` share links with QR codes, passcode and lead-capture gates, reader analytics, multi-tenant Enterprise organizations, and live **Razorpay Subscriptions** backed by **Clerk Auth** and **Supabase PostgreSQL**.

- **Full Technical Handbook:** [docs/DOCUMENTATION.md](docs/DOCUMENTATION.md)
- **Frontend SPA Guide:** [frontend/README.md](frontend/README.md)
- **Backend API & Billing Guide:** [server/README.md](server/README.md)
- **Interactive System Diagrams (Archify):** [Architecture Viewer](docs/diagrams/flipverse-architecture.html) · [Billing & Share Sequence Viewer](docs/diagrams/flipverse-billing-share.html)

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

## SaaS Plans, Quotas & RBAC Matrix

Plans and roles are strictly enforced by PostgreSQL `CHECK` constraints (`users_plan_check`, `users_role_check`, `users_free_role_only_viewer`, `users_standard_no_admin`, `profiles_billing_status_check`) and server middleware:

| Tier (`plan_tier`) | Default / Allowed Roles | Monthly / Annual (USD Config) | Monthly / Annual (INR Catalog) | Ebook Generation Limit | Daily Share Limit (UTC) | Cloud Storage Limit | Orgs & Custom Domains |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`free`** | `viewer` only | `$0` | `₹0` | `3` lifetime ebooks | `0` (sharing locked) | `1 GB` (`1024 MB`) | Disabled |
| **`standard`** | `viewer`, `editor` | `$12/mo` · `$99/yr` | `₹999/mo` · `₹9,590/yr` | Unlimited | `200` / day | `10 GB` (`10240 MB`) | Disabled |
| **`enterprise`** | `viewer`, `editor`, `admin` | `$49/mo` · `$399/yr` | `₹3,999/mo` · `₹38,390/yr` | Unlimited | Unlimited | `100 GB` (`102400 MB`) | Enabled |

---

## Billing & Share Access Flow

![Flipverse Billing Upgrade & Share Access Sequence](docs/diagrams/flipverse-billing-share.svg)

---

## Repository Structure

```text
Flipbook/
├── package.json                     Root workspace scripts (build, start, dev, test)
├── docker-compose.yml               Local Redis 7 + Dockerized worker-pdf stack
├── wrangler.toml                    Cloudflare Workers & R2 edge routing config
├── frontend/                        React 18 + TypeScript + Vite 8 + Tailwind CSS 3 SPA
│   ├── README.md                    Frontend documentation
│   └── src/                         App, pages, components, features (auth, home), stores
├── server/                          Node.js + Express + TypeScript REST API & webhooks
│   ├── README.md                    Backend API documentation
│   ├── src/                         Routes, services, repositories, middleware, config
│   └── test/                        Unit, security, RBAC, billing, and E2E test suites
├── workers/
│   └── edge-router.ts               Cloudflare Worker (OG bot tags, embed CSP, R2 proxy)
├── worker-pdf/
│   └── src/worker.ts                BullMQ + Redis + Sharp async PDF rasterization worker
├── supabase/
│   └── migrations/                  PostgreSQL schema, RLS, RBAC & Razorpay migrations (001–022)
└── docs/
    ├── DOCUMENTATION.md             Complete technical handbook & operations manual
    ├── ARCHITECTURE_AUDIT.md        Architecture audit notes
    ├── SYSTEM_DESIGN.md             Target scaling design notes
    └── diagrams/                    Verified Archify interactive HTML & static SVG diagrams
```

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

### 5. Run Test Suites
```bash
npm test
```
Executes all 6 server validation/RBAC/security/billing/organization suites and all 3 frontend utility/security suites.
