# Flipverse — Target System Design

> **Goal:** Achieve Heyzine-grade read-path unit economics (zero-egress CDN + lazy page loading + buffered analytics) while supporting **any organization and domain** with composable multi-tenant RBAC, async PDF workers, `pgvector` AI RAG, and 3D WebGL rendering.

---

## 1. High-Level Architecture

```mermaid
flowchart LR
    subgraph WritePath["Asynchronous Write Path (Heavy)"]
        U["Creator / REST API"] -->|"1. Request presigned PUT"| Edge["API / Edge Function"]
        U -->|"2. Direct upload PDF"| R2Raw["Cloudflare R2 (raw PDFs)"]
        Edge -->|"3. Enqueue job"| Q["Redis / BullMQ"]
        Q --> W["Stateless PDF Workers (Poppler / MuPDF)"]
        W -->|"4a. WebP pages + thumb + manifest.json"| R2CDN["Cloudflare R2 (/{org_id}/{book_id}/)"]
        W -->|"4b. Page chunks + embeddings"| PG[("Supabase Postgres + pgvector")]
        W -->|"4c. Webhook flipbook.ready"| WH["Customer Webhook"]
    end

    subgraph ReadPath["Edge-Cached Read Path (Ultra-Light)"]
        R["Public / QR / SSO / Embed Reader"] -->|"1. GET /view/:id or /embed/:id"| CFW["Cloudflare Edge Worker"]
        CFW -->|"Bot UA → OG HTML"| CFW
        CFW -->|"2. Validate token/passcode/origins"| CFW
        R -->|"3. Fetch manifest + N-1, N, N+1 WebP"| CDN["Cloudflare CDN (R2)"]
        R -->|"4. navigator.sendBeacon()"| Analytics["Buffered Analytics / Tinybird / Batch RPC"]
        R -->|"5. AI Q&A"| RAG["RAG Endpoint (pgvector + Workers AI)"]
    end
```

---

## 2. Recommended Production Stack

| Layer | Target Tech | Role & Scaling Rationale |
| :--- | :--- | :--- |
| **Frontend & Edge** | React SPA (or Next.js App Router) + `workers/edge-router.ts` | Edge OG tags for crawlers, token validation, custom domain routing, per-tenant `frame-ancestors` CSP |
| **Database & Auth** | **Supabase (PostgreSQL + RLS + `pgvector`)** + **Clerk** | Single source of truth; multi-tenant `org_id` isolation; B2B/enterprise SSO & SAML |
| **Storage & CDN** | **Cloudflare R2** + **Cloudflare CDN** | `$0` egress fees; scoped prefixes `/{org_id}/{book_id}/` |
| **Async PDF Workers** | **Redis (BullMQ)** + Node/Python workers (Poppler / MuPDF) on Fly.io / Render | Isolates CPU/RAM-heavy rasterization from web/API servers |
| **AI / RAG** | `pgvector` + Cloudflare Workers AI (`@cf/meta/llama-3-8b-instruct` + embedding model) | Semantic retrieval with page citations across any document domain |
| **Analytics** | `navigator.sendBeacon()` → queue/buffer → Tinybird / PostHog / batched Supabase RPC | Absorbs viral/event/launch traffic spikes without locking Postgres |

---

## 3. Data & Storage Layout

### 3.1 R2 Object Key Convention
```text
/{org_id}/{book_id}/
  ├── source.pdf                  # Original uploaded PDF (private)
  ├── manifest.json               # Page count, dimensions, hotspots, viewer settings
  ├── cover.webp                  # Cover thumbnail for dashboard & OG tags
  └── pages/
      ├── low/001.webp ...        # Fast preview / low-DPI
      └── high/001.webp ...       # Retina / zoom-DPI
```

### 3.2 Universal Multi-Tenant & RAG Schema (Supabase Postgres)
- `organizations (id, name, slug, plan_tier, seat_limit, custom_domain, branding_json)`
- `workspaces (id, org_id, name, slug)` — generic grouping for teams, clients, campaigns, departments, or projects
- `org_memberships (id, org_id, user_id, role)` — universal roles: `owner | admin | editor | viewer`
- `flipbooks` — add `org_id`, `workspace_id`, `manifest_url`, `access_mode` (`public_link | passcode | lead_gate | org_sso | grant_only`), `allowed_embed_origins text[]`
- `book_chunks (id, flipbook_id, org_id, page_number, content, embedding vector(768))` — indexed with HNSW/IVFFlat for RAG
- `api_keys` & `webhook_endpoints` — scoped by `org_id` for developer automation

---

## 4. Key Request Flows

1. **Upload & Conversion:** Client or REST API requests presigned R2 URL (validated for Clerk JWT or API key, org quota, `%PDF-` magic bytes) → uploads directly to R2 → API enqueues BullMQ job → worker extracts text, renders `low/` + `high/` WebP pages + `cover.webp` + `manifest.json` to R2, inserts `book_chunks` embeddings into `pgvector`, and fires `flipbook.ready` webhook.
2. **High-Concurrency Read (QR / Share Link):** Visitor opens link or scans QR → Edge Worker validates share token / passcode cookie at edge → viewer loads `manifest.json` and prefetches only `N-1, N, N+1` WebP pages from Cloudflare CDN (0 primary DB queries for public/unlisted books).
3. **Domain-Locked Embeds:** On `/embed/:id`, `workers/edge-router.ts` reads cached `allowed_embed_origins` for the book/org and emits `Content-Security-Policy: frame-ancestors 'self' https://app.customer.com ...` (supporting any website, customer portal, CMS, or LMS).
