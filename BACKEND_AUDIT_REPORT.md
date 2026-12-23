# Flipverse Backend Forensic Audit Report

**Scope:** `worker-api/` (`src/`, `migrations/`, `wrangler.toml`), `workers/edge-router.ts`, root `wrangler.toml`, and `worker-pdf/src/worker.ts`.  
**Mode:** Stage 1 Read-Only Audit. Zero source files modified.  
**Baseline:** `flipverse-worker-api` bundle `771.36 KiB` (`159.82 KiB` gzip), `flipverse-edge-router` bundle `11.36 KiB` (`3.74 KiB` gzip), 14 Vitest files / 66 tests (prior run) / 13 files / 63 tests (post-cleanup).

---

## Executive Summary

The migrated TypeScript backend is functionally sound and well-secured (transaction-scoped `withWorkspaceTx`, `prepare: false` for Hyperdrive, WebCrypto Svix/PBKDF2/HMAC, SSRF guards, parameterized queries, and native R2 bindings). However, it carries **severe latency, KV quota, and memory/subrequest risks** that explain slow loads and will hit Cloudflare Free-Tier limits under modest traffic:

1. **P0 — N+1 DB & sequential presign loop in `handleListFlipbooks`** ([flipbookHandler.ts](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L226-L232), [flipbookAssets.ts](file:///Users/abby/Flipbook/worker-api/src/service/flipbookAssets.ts#L50-L135)): Up to `3 × N` sequential SQL queries (`mediaVaultRepo.getById`) plus sequential `aws4fetch` HMAC presigning per flipbook page.
2. **P0 — `CACHE_KV` write/delete exhaustion risk** (Free Tier: 1,000 writes/day & 1,000 deletes/day): 30 s TTL `writeKvJson` on list/read routes, `kv.put('fb_list_ver', ...)` + `kv.delete(...)` on every flipbook write, and KV-backed lockout counters — while **`caches.default` (Workers Cache API) is completely unused**.
3. **P0 — Missing `ORDER BY created_at DESC` & `pg_trgm` indexes** on `public.flipbooks` ([flipbookRepo.ts](file:///Users/abby/Flipbook/worker-api/src/repository/flipbookRepo.ts#L295-L345), [006_perf_covering_indexes.sql](file:///Users/abby/Flipbook/worker-api/migrations/006_perf_covering_indexes.sql)).
4. **P1 — Uncached CORS preflights (`Access-Control-Max-Age` missing)**, redundant double JWT verification (`optionalClerkAuth` + `requireClerkAuth`), and global middleware overhead on `/healthz`, `/readyz`, `/api/plans`, and `OPTIONS` ([corsSecurity.ts](file:///Users/abby/Flipbook/worker-api/src/http/middleware/corsSecurity.ts), [clerkAuth.ts](file:///Users/abby/Flipbook/worker-api/src/http/middleware/clerkAuth.ts), [index.ts](file:///Users/abby/Flipbook/worker-api/src/index.ts#L176-L216)).
5. **P1 — Full in-memory buffering in `PrivacyService` & `16 MB` JSON body decode** ([privacyService.ts](file:///Users/abby/Flipbook/worker-api/src/service/privacyService.ts#L76-L95), [flipbookHandler.ts](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L323)).
6. **P1 — `cascadePurge` deletes DB rows before R2 objects and swallows R2 errors**, risking permanent R2 orphans ([cascadePurge.ts](file:///Users/abby/Flipbook/worker-api/src/cron/cascadePurge.ts#L39-L73)).
7. **P1 — `worker-pdf` runs sequential Sharp resize, sequential R2 PUTs, sequential AI embedding HTTP calls, and row-by-row `book_chunks` inserts** ([worker-pdf/src/worker.ts](file:///Users/abby/Flipbook/worker-pdf/src/worker.ts#L124-L280)).

---

## Findings by Dimension & Severity

### 1. PostgreSQL & Hyperdrive Query Efficiency

#### P0 Critical
- **N+1 `mediaVaultRepo.getById` inside `handleListFlipbooks`:**  
  [flipbookHandler.ts:226-232](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L226-L232) calls `resolveFlipbookAssetUrls(tx, r2, item, ...)` sequentially for every flipbook returned. Inside [flipbookAssets.ts:90-135](file:///Users/abby/Flipbook/worker-api/src/service/flipbookAssets.ts#L90-L135), `resolveStyleMediaRefs` executes up to 3 sequential `SELECT` queries (`logo.assetId`, `background.imageAssetId`, `backgroundAudio.assetId`) per book. On a 50–200 book list, this generates **150–600 serial DB round-trips inside one transaction**.  
  *Fix:* Collect all unique `assetId`s across `res.items`, fetch once via `WHERE id = ANY(${toPgUuidArray(ids)}::uuid[])`, and resolve URLs from an in-memory `Map`.
- **Missing partial index for `FlipbookRepo.list` (`ORDER BY created_at DESC`):**  
  [flipbookRepo.ts:343](file:///Users/abby/Flipbook/worker-api/src/repository/flipbookRepo.ts#L343) orders by `created_at DESC`, whereas [006_perf_covering_indexes.sql](file:///Users/abby/Flipbook/worker-api/migrations/006_perf_covering_indexes.sql) only indexes `(user_id, updated_at DESC)` and `(workspace_id, updated_at DESC)`. Missing partial indexes force sorting/scanning on every list load.  
  *Fix:* Add `idx_flipbooks_user_active_created`, `idx_flipbooks_public_active_created`, and `idx_flipbooks_workspace_active_created` (`WHERE deleted_at IS NULL`) in `019_perf_optimization_indexes.sql`.
- **Unindexed leading-wildcard `ILIKE` search:**  
  [flipbookRepo.ts:295](file:///Users/abby/Flipbook/worker-api/src/repository/flipbookRepo.ts#L295) runs `COALESCE(title,'') ILIKE '%' || $q || '%' OR COALESCE(description,'') ILIKE '%' || $q || '%'` with no `pg_trgm` GIN index, causing a sequential scan on every search query.  
  *Fix:* Add `CREATE EXTENSION IF NOT EXISTS pg_trgm;` and GIN trigram indexes on `title` and `description` (`WHERE deleted_at IS NULL`).

#### P1 High
- **Sequential `INSERT` loops on writes:**
  - [categoryRepo.ts:242-247](file:///Users/abby/Flipbook/worker-api/src/repository/categoryRepo.ts#L242-L247): inserts up to 10 `ebook_categories` rows one by one.
  - [sharingRepo.ts:458-464](file:///Users/abby/Flipbook/worker-api/src/repository/sharingRepo.ts#L458-L464): inserts `share_link_invites` one by one per email.
  - [worker-pdf/src/worker.ts:124-136](file:///Users/abby/Flipbook/worker-pdf/src/worker.ts#L124-L136): inserts `book_chunks` one row at a time (up to 500 serial round-trips).  
  *Fix:* Replace with single multi-row `INSERT ... SELECT unnest(...)` queries.
- **Unauthenticated public reads open full transactions + `set_config`:**  
  `handleListFlipbooks` (guest), `handleGetFlipbook` (public), and `handleResolveCustomDomain` call `withWorkspaceTx(sql, { userId: '' }, ...)` which executes `BEGIN` → optional `set_config` → query → `COMMIT` (+2 extra round-trips to Supabase on every uncached public read). Because `flipverse_app` has `BYPASSRLS`, public read-only queries can run directly on `sql` without transaction overhead.
- **`FlipbookRepo.list` uses `COUNT(*) OVER()` + correlated `categories_json` subquery:**  
  [flipbookRepo.ts:328-336](file:///Users/abby/Flipbook/worker-api/src/repository/flipbookRepo.ts#L328-L336) evaluates a correlated subquery per row for categories and forces a full-window count via `COUNT(*) OVER()`. Note: `list` already projects `page_count` instead of full `pages`/`page_manifest`/`lead_form_config`/`reader_input_config`, which is good.
- **Per-request `postgres.js` pool size `max: 5`:**  
  [client.ts:6-12](file:///Users/abby/Flipbook/worker-api/src/platform/postgres/client.ts#L6-L12) correctly uses `prepare: false` and `fetch_types: false`. However, `max: 5` is unnecessary for a single request lifecycle and risks exhausting upstream connections under bursts. Using `max: 1` (or `max: 2` only where parallel queries run) is tighter and safer.

#### P2 Medium
- **Single-use `withWorkspaceTx` called 3× sequentially in `PrivacyService`:** Already consolidated into 1 tx for reads, plus 1 tx for `create` and 1 for `markCompleted`. Acceptable, though `markCompleted`/`markFailed` can run directly on `sql` or a single helper.
- **Advisory lock contention check:** `pg_advisory_xact_lock(hashtext(userId))` in [flipbookRepo.ts:463](file:///Users/abby/Flipbook/worker-api/src/repository/flipbookRepo.ts#L463) is per-user (low contention). `share_daily_quotas` uses atomic `INSERT ... ON CONFLICT DO UPDATE ... WHERE share_count < 200` ([sharingRepo.ts:407-415](file:///Users/abby/Flipbook/worker-api/src/repository/sharingRepo.ts#L407-L415)) — lock-safe and optimal. `workspaceRepo.ts:202` uses `FOR UPDATE` scoped to workspace membership — safe.

---

### 2. Cloudflare Workers Runtime, CPU, Memory & Free-Tier Quota Traps

#### P0 Critical
- **Complete `CACHE_KV` Write/Delete Audit — Severe Free-Tier Exhaustion Risk (1,000 writes/day, 1,000 deletes/day):**

  | File & Line | Operation | TTL / Trigger | Quota Risk |
  | :--- | :--- | :--- | :--- |
  | [flipbookAssets.ts:410-412](file:///Users/abby/Flipbook/worker-api/src/service/flipbookAssets.ts#L410-L412) | `kv.put('fb_list_ver')` + 2× `kv.delete('fb_pub:v1:*')` | Every flipbook create/update/delete/organize | **Critical** (3 write/delete ops per mutation) |
  | [flipbookHandler.ts:238](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L238) | `writeKvJson('fb_list:v1:...')` | 30 s TTL on every guest list miss | **Critical** (up to 2,880 writes/day/query) |
  | [flipbookHandler.ts:308-310](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L308-L310) | 2× `writeKvJson('fb_pub:v1:...')` | 30 s TTL on every public book miss (by id + slug) | **Critical** |
  | [categoryHandler.ts:50,70,90,107](file:///Users/abby/Flipbook/worker-api/src/http/handlers/categoryHandler.ts#L50) | `writeKvJson` (30 s) + `deleteKvKey` | Every list miss + every CUD | **High** |
  | [collectionHandler.ts:57,76,105,123,148](file:///Users/abby/Flipbook/worker-api/src/http/handlers/collectionHandler.ts#L57) | `writeKvJson` (30 s) + `deleteKvKey` | Every list miss + every CUD/move | **High** |
  | [sharingHandler.ts:206,254-321,346](file:///Users/abby/Flipbook/worker-api/src/http/handlers/sharingHandler.ts#L346) | `writeKvJson` (30 s) + 1–2× `deleteKvKey` | Every share resolve miss + every update/revoke/rotate | **High** |
  | [platformHandler.ts:506,523,552](file:///Users/abby/Flipbook/worker-api/src/http/handlers/platformHandler.ts#L506) | `writeKvJson` (60 s) + `deleteKvKey` | Every custom domain miss + add/delete | **Medium** |
  | [authService.ts:40,95](file:///Users/abby/Flipbook/worker-api/src/service/authService.ts#L95) | `writeKvJson` (180 s) + `deleteKvKey` | Every `/api/auth/me/access` miss + role/plan change | **Medium** |
  | [flipbookHandler.ts:1180,1218](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L1180) | `writeKvJson` (1800 s) + `deleteKvKey` | Every upload presign + complete | **Appropriate for KV** |
  | [rateLimit.ts:55,61](file:///Users/abby/Flipbook/worker-api/src/http/middleware/rateLimit.ts#L55) | `kv.put` + `kv.delete` | Every failed passcode attempt / success | **Medium** (abuse vector on brute-force) |

  *Fix:* Move all ephemeral public/read caches (`fb_list`, `fb_pub`, `share`, `cdom`) to **`caches.default`** (Workers Cache API — zero KV quota, ~1 ms local PoP latency) with proper `Cache-Control` + explicit `cache.delete(...)`. For per-user short-lived KV caches (`auth`, `categories`, `collections`), raise TTLs (e.g., 5–15 m for auth snapshot; drop 30 s KV caching on categories/collections in favor of fast indexed Postgres + `ETag` or 5 m TTL). Keep `CACHE_KV` strictly for `pendingUploads` and small durable invalidation markers.

#### P1 High
- **16 MB JSON body limit in `handleCreateFlipbook`:**  
  [flipbookHandler.ts:323](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L323) calls `decodeJson(c.req.raw, 16 * 1024 * 1024, false)`. Parsing a 16 MB JSON string in V8 easily spikes 50–80 MB heap inside a 128 MB Workers isolate.  
  *Fix:* Cap metadata JSON payloads at `2 MB` (matching `cfg.maxBodyBytes`); large page manifests should be uploaded to R2 directly.
- **Legacy `scryptSync` fallback risks 10 ms CPU ceiling (Error 1102):**  
  [crypto.ts:132-145](file:///Users/abby/Flipbook/worker-api/src/util/crypto.ts#L132-L145) calls Node's synchronous `scryptSync` for legacy `scrypt$` hashes. New hashes already use native WebCrypto `PBKDF2-SHA256` (good), which executes outside JS CPU time.  
  *Fix:* Re-hash legacy `scrypt$` or raw SHA-256 passcodes to `pbkdf2$` on successful verification (lazy upgrade), and verify `PBKDF2` iteration count remains within Workers limits.
- **Sequential `resolveR2AssetUrl` / `aws4fetch` presigning loop:**  
  [flipbookAssets.ts:68-83](file:///Users/abby/Flipbook/worker-api/src/service/flipbookAssets.ts#L68-L83) awaits `resolveR2AssetUrl` serially for every page's `imageUrl`, `lowResUrl`, and `highResUrl` (e.g., 100 pages × 3 URLs = 300 sequential HMAC-SHA256 ops).  
  *Fix:* Use `Promise.all` (or prefer public CDN/R2 URLs for public flipbooks to skip presigning completely).

#### P2 Medium
- **Bundle size & cold start:** `flipverse-worker-api` is `771.36 KiB` (`159.82 KiB` gzip, 22 ms startup), which is healthy. `node:crypto` is imported solely for `scryptSync` and `timingSafeEqual` in [crypto.ts:1](file:///Users/abby/Flipbook/worker-api/src/util/crypto.ts#L1). `timingSafeEqual` can be replaced with a 6-line pure-JS XOR loop (zero `node:crypto` import overhead once legacy `scrypt$` is retired).
- **Workers AI cost/neuron risk:** [platformHandler.ts:97-115](file:///Users/abby/Flipbook/worker-api/src/http/handlers/platformHandler.ts#L97-L115) runs `@cf/meta/llama-3-8b-instruct` with `max_tokens: 1024` without caching summaries for unchanged books. Caching `ai-summary` in Postgres/R2 per `(flipbook_id, version)` saves neurons dramatically.

---

### 3. Caching, Edge Routing & Asset Delivery

#### P1 High
- **`edge-router.ts` lacks `CACHE_KV` binding in root `wrangler.toml`:**  
  [edge-router.ts](file:///Users/abby/Flipbook/workers/edge-router.ts) checks `env.CACHE_KV` in `fetchFlipbookMetadata` and `resolveCustomDomainFlipbookId`, but root [wrangler.toml](file:///Users/abby/Flipbook/wrangler.toml) does not declare `CACHE_KV`, so **every `/embed/:id` and social bot `/view/:id` request makes an uncached `API_WORKER` subrequest**.  
  *Fix:* Use `caches.default` (zero KV quota) inside `edge-router.ts` for public flipbook metadata and custom domain resolution.
- **Unused `FLIPBOOK_BUCKET` binding and deprecated `pages_build_output_dir` in root `wrangler.toml`:**  
  [wrangler.toml:10,16-19](file:///Users/abby/Flipbook/wrangler.toml#L10-L19) declares `FLIPBOOK_BUCKET` (never referenced in `edge-router.ts`) and triggers a Wrangler warning for `pages_build_output_dir` under `[assets]`.
- **`resolveFlipbookAssetUrls` uses presigned URLs instead of public/cached URLs for public books:**  
  Presigning changes URLs every 15 minutes (`expiresIn: 900`), **busting browser and CDN caches** on every refresh even when the book hasn't changed. Public flipbook assets should use stable URLs (custom R2 domain or `/api/assets/r2/*` with `Cache-Control: public, max-age=86400, immutable` for versioned keys).

---

### 4. Middleware, Auth & Request Lifecycle

#### P1 High
- **Missing `Access-Control-Max-Age` on CORS preflights:**  
  [corsSecurity.ts:60-62](file:///Users/abby/Flipbook/worker-api/src/http/middleware/corsSecurity.ts#L60-L62) returns `204` for `OPTIONS` without `Access-Control-Max-Age`, forcing browsers to send a full preflight round-trip on virtually every cross-origin API request from `https://flipverse-books.vercel.app`.  
  *Fix:* Set `Access-Control-Max-Age: 86400` (24 hours) on preflight responses.
- **Redundant double JWT verification + global middleware overhead:**  
  [index.ts:207-210](file:///Users/abby/Flipbook/worker-api/src/index.ts#L207-L210) runs `optionalClerkAuth` on `*` (even on `OPTIONS`, `/healthz`, `/readyz`, `/api/plans`, `/webhooks/*`). When a token is expired or invalid, `optionalClerkAuth` calls `verifier.verifyToken(token)` and silently discards the reason, then `requireClerkAuth` calls `verifier.verifyTokenDetailed(token)` a **second time**!  
  *Fix:* Skip `optionalClerkAuth` on `OPTIONS`, `/healthz`, `/readyz`, `/webhooks/*`, and cache the `VerifyTokenResult` on context (`c.set('authResult', res)`) so `requireClerkAuth` never verifies twice.
- **Rate limiter runs AFTER global JWT verification:**  
  On routes using `authRequired` + `stdRateLimit`, `optionalClerkAuth` runs first even for unauthenticated/abusive floods. For public sensitive routes (`/api/security/verify-turnstile`, `/api/invitations/preview`, `/api/analytics/ingest`), rate limiting should stay before any DB/Clerk call.

#### P2 Medium
- **JWKS caching is well implemented:** [verifier.ts:13-14,106-120](file:///Users/abby/Flipbook/worker-api/src/platform/clerk/verifier.ts#L106-L120) caches JWKS in module memory (15 m TTL, 4 m stale-while-revalidate, `If-None-Match` ETag revalidation, and in-flight request deduplication). Cold-isolate fetches can be reduced further by backing JWKS fetches with `caches.default`.
- **Noisy `info` logging per request:** [logger.ts:34-35](file:///Users/abby/Flipbook/worker-api/src/http/middleware/logger.ts#L34-L35) logs an `info` JSON event on every `2xx` request (plus `[observability] enabled = true` already logs fetch events). Consider sampling or keeping `info` strictly for slow/error/mutation requests if observability log volume grows.

---

### 5. Concurrency, Reliability & Error Handling

#### P1 High
- **`cascadePurge` deletes DB rows BEFORE deleting R2 objects and swallows errors:**  
  [cascadePurge.ts:39-73](file:///Users/abby/Flipbook/worker-api/src/cron/cascadePurge.ts#L39-L73) permanently deletes up to 50 `flipbooks` rows, then attempts R2 deletion with `.catch(() => undefined)` / `.catch(() => 0)`. Any transient R2 error or subrequest limit leaves **permanent orphan files with no DB record to retry**.  
  *Fix:* Delete R2 objects first (or track cleanup failures in a retry table / only delete DB rows whose R2 prefix delete succeeded), and bound concurrent prefix deletes cleanly (e.g., concurrency 4, budget-capped per tick).
- **`PrivacyService.buildAndStreamExport` buffers full JSON before streaming:**  
  [privacyService.ts:76-95](file:///Users/abby/Flipbook/worker-api/src/service/privacyService.ts#L76-L95) constructs a single `JSON.stringify(...)` string + `Uint8Array` in memory and writes it in one chunk, defeating the `TransformStream`. Also swallows the error inside `catch {}` without logging.  
  *Fix:* Stream JSON sections incrementally (`profile`, `workspaces`, paginated `flipbooks`) into the `TransformStream` writer and log failure cause cleanly.
- **`scheduleBackground` fallback swallows unhandled rejections:**  
  `void promise;` in [flipbookHandler.ts:126](file:///Users/abby/Flipbook/worker-api/src/http/handlers/flipbookHandler.ts#L126) and [privacyHandler.ts:13](file:///Users/abby/Flipbook/worker-api/src/http/handlers/privacyHandler.ts#L13) should attach `.catch(...)` with structured logging so background failures are never invisible.

#### P2 Medium
- **`r2OrphanCleanup` runs sequential DB updates per item:** [r2OrphanCleanup.ts:43-44](file:///Users/abby/Flipbook/worker-api/src/cron/r2OrphanCleanup.ts#L43-L44) calls `markDeleted` one by one per object. Collect succeeded IDs and batch-update in a single `UPDATE ... WHERE id = ANY(...)` query at the end of the cron tick.
- **`staging` environment parity gap:** `worker-api/wrangler.toml` `[env.staging]` lacks `HYPERDRIVE`, `CACHE_KV`, `AI`, `RATE_LIMITER_STD`, and `RATE_LIMITER_SENSITIVE` bindings.

---

### 6. `worker-pdf/` Container Optimization

#### P1 High
- **Sequential page processing loop (`sharp` + R2 PUT + Workers AI embedding):**  
  [worker-pdf/src/worker.ts:218-262](file:///Users/abby/Flipbook/worker-pdf/src/worker.ts#L218-L262) processes every page 100% sequentially (read PNG → `sharp` metadata → resize low → resize high → PUT low → PUT high → PUT cover → HTTP call to Cloudflare AI embedding API → `job.updateProgress`). For a 100-page PDF, this takes **minutes** unnecessarily.  
  *Fix:* Reuse a single `sharp(rawBuf).clone()` pipeline per page (avoiding decoding the PNG 3 times!), upload `low` + `high` + `cover` in parallel with `Promise.all`, batch pages with bounded concurrency (e.g., 4), and throttle `job.updateProgress` to every ~5% instead of every page.
- **Row-by-row `book_chunks` INSERT:**  
  [worker-pdf/src/worker.ts:124-136](file:///Users/abby/Flipbook/worker-pdf/src/worker.ts#L124-L136) inserts chunks one query at a time (and omits `org_id` / `chunk_index` columns even though `chunkRows` populates them!).  
  *Fix:* Batch insert with a single multi-row parameterized `INSERT`.
- **Full PDF buffered in RAM twice (`pdfRes.arrayBuffer()` → `Buffer.from`):**  
  [worker-pdf/src/worker.ts:189-198](file:///Users/abby/Flipbook/worker-pdf/src/worker.ts#L189-L198) buffers up to 100 MB PDF into Node heap before writing to `tmpDir`.  
  *Fix:* Stream `pdfRes.body` directly to `fs.createWriteStream(pdfPath)` while counting bytes and checking `%PDF-` header on the first chunk.

#### P2 Medium
- **Explicit `r2_prefix` consistency:** Already normalized properly via `normalizeR2Prefix(r2Prefix, orgId, flipbookId)`. Good.
- **Temp dir cleanup:** Properly handled in `finally { fs.promises.rm(tmpDir, { recursive: true, force: true }) }`.

---

### 7. Code Duplication, Architecture & Dead Code

#### P2 Medium
- **Duplicated `scheduleBackground` helper** across `flipbookHandler.ts`, `platformHandler.ts`, and `privacyHandler.ts` — extract once into `src/http/context.ts` or `src/http/httpx/`.
- **Oversized handlers (`flipbookHandler.ts` 1,604 lines, `platformHandler.ts` 967 lines):** Good candidates to keep focused in Batch 4 without altering any API contract.
- **Duplicate route registration aliases** in [index.ts:302-335,381-391](file:///Users/abby/Flipbook/worker-api/src/index.ts#L302-L335): `/api/flipbooks` and `/api/ebooks` share a loop cleanly (good), whereas `verify-passcode`, `share-links`, and `grants` are registered twice manually (trivial cleanup).
- **Unused config field & binding:** `CLOUDFLARE_ZONE_ID` in [env.ts](file:///Users/abby/Flipbook/worker-api/src/config/env.ts) and `FLIPBOOK_BUCKET` in root [wrangler.toml](file:///Users/abby/Flipbook/wrangler.toml) are unused.

---

## Ranked Optimization Plan (Stage 2 Batches)

| Batch | Scope | Key Changes | Expected Impact |
| :--- | :--- | :--- | :--- |
| **Batch 1 — DB, Indexes & N+1 Fixes** | `migrations/019_perf_optimization_indexes.sql`, `flipbookAssets.ts`, `flipbookRepo.ts`, `categoryRepo.ts`, `sharingRepo.ts`, `client.ts` | Batch `mediaVaultRepo.getById` (kill N+1), add `created_at DESC` partial indexes + `pg_trgm` GIN indexes, batch `ebook_categories`/`share_link_invites` inserts, drop unnecessary transactions on public reads, `max: 1` per-request client | **-80% to -95% DB queries** on flipbook list; eliminates full table scans on search & list sort |
| **Batch 2 — Caching, KV Quota, CORS & Auth Hot Path** | `corsSecurity.ts`, `clerkAuth.ts`, `index.ts`, `flipbookHandler.ts`, `sharingHandler.ts`, `platformHandler.ts`, `authService.ts`, `workers/edge-router.ts` | Add `Access-Control-Max-Age: 86400`, cache `VerifyTokenResult` (no double JWT verify), skip auth on `/healthz`/`/readyz`/`OPTIONS`/`/webhooks/*`, move public ephemeral caches (`fb_list`, `fb_pub`, `share`, `cdom`, `edge-router` metadata) from `CACHE_KV` to `caches.default`, parallelize `resolveR2AssetUrl` with `Promise.all` | **-85% to -95% KV writes/deletes** (protects 1,000/day free cap); cuts CORS preflight latency in half; faster auth & public reads |
| **Batch 3 — Streaming, Limits, Cron & `worker-pdf`** | `flipbookHandler.ts`, `privacyService.ts`, `cascadePurge.ts`, `r2OrphanCleanup.ts`, `worker-pdf/src/worker.ts` | Lower create metadata JSON limit `16 MB → 2 MB`, stream privacy export incrementally, delete R2 before DB rows in `cascadePurge` + batch `markDeleted` in `r2OrphanCleanup`, stream PDF download + `sharp.clone()` + bounded concurrency + batched `book_chunks` insert in `worker-pdf` | Eliminates OOM/orphan risks; **3–5× faster PDF conversions** |
| **Batch 4 — Cleanup & Deduplication** | `src/http/context.ts`, `index.ts`, `wrangler.toml`, `worker-api/src/util/crypto.ts` | Deduplicate `scheduleBackground` (with safe `.catch()` logging), remove unused `FLIPBOOK_BUCKET` & deprecated `pages_build_output_dir`, align `staging` docs/config, lazy-replace `node:crypto` `timingSafeEqual` | Cleaner, smaller, easier-to-maintain codebase with zero behavioral drift |

**Verification Gate (per batch):** `worker-api` typecheck + Vitest, `worker-pdf` build, `wrangler deploy --dry-run` for both Workers, zero-comment check on `worker-api/src/` and `workers/`.
