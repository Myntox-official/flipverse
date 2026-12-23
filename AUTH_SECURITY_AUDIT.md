# Flipverse Auth, Session & Website Security Forensic Audit

**Scope:** `worker-api/` (`src/platform/clerk/`, `src/http/middleware/`, `src/service/`, `src/http/handlers/`, `src/util/crypto.ts`, `src/index.ts`), `workers/edge-router.ts`, and `frontend/src/`.  
**Mode:** Stage 1 Read-Only Audit. Zero source files modified.

---

## Executive Summary

The backend already has strong baseline security (WebCrypto Svix HMAC, PBKDF2 passcode hashing, strict SSRF host blocking, constant-time comparisons, HTML-escaped OG tags and QR print card, strict `allowedEmbedOrigins` regex in `edge-router.ts`, and zero JWT/API-key persistence in `localStorage`/`sessionStorage`).

However, **7 high-priority auth/session/CSRF/cache gaps** remain:

1. **P0 — `verifier.ts` does not pin `algorithms: ['RS256']`, skips `azp` when omitted, and lacks `kid`-miss JWKS refresh throttling.**
2. **P0 — Cookie-authenticated (`__session`) mutations have NO CSRF `Origin` / `Sec-Fetch-Site` check.**
3. **P0 — Passcode unlock cookie HMAC (`sharingHandler.ts`) is NOT bound to `passcode_hash` fingerprint** and falls back to a hardcoded secret string when `shareCookieSecret` is empty.
4. **P1 — Clerk `session.revoked` / `session.removed` webhooks are no-ops** (`webhookService.ts:183-186`), leaving revoked sessions usable until JWT expiry (~60 s) and cached auth snapshots usable for 180 s.
5. **P1 — `webhookService.ts:212` gates `invalidateUserAuthCache` behind `if (processed && kv)`** even though `authService` moved to `caches.default` (no KV needed).
6. **P1 — `corsSecurity.ts` omits `Vary: Origin` when unallowed, omits `Pragma: no-cache`, and misses `/api/v1/auth` and `/api/orgs` in `no-store`.**
7. **P2 — `SignInPage.tsx` / `SignUpPage.tsx` check `rt.startsWith('/') && !rt.startsWith('//')` but do not block `/\` backslash redirects** (`sanitizeRedirectPath` exists in `frontend/src/utils/safeUrl.ts` and should be reused everywhere).

---

## Findings by Check & Severity

### 1. JWT Cryptography & Claims (`verifier.ts`, `clerkAuth.ts`)
- **P0 — Unpinned JWS algorithm:** [verifier.ts:194-198](file:///Users/abby/Flipbook/worker-api/src/platform/clerk/verifier.ts#L194-L198) calls `jwtVerify(token, localJwks, { clockTolerance: 30, issuer: this.issuerUrl || undefined })` without `algorithms: ['RS256']`. *Fix:* Pin `algorithms: ['RS256']`.
- **P0 — `azp` claim bypassed when omitted:** [verifier.ts:200-204](file:///Users/abby/Flipbook/worker-api/src/platform/clerk/verifier.ts#L200-L204) checks `if (this.authorizedParties.size > 0 && payload.azp !== undefined)`. Tokens issued without `azp` bypass the allowlist. *Fix:* Reject missing `azp` whenever `authorizedParties.size > 0` in production (or require match whenever `authorizedParties` is configured).
- **P0 — JWKS `kid`-miss refresh DoS:** [verifier.ts:157-166](file:///Users/abby/Flipbook/worker-api/src/platform/clerk/verifier.ts#L157-L166) refreshes JWKS whenever `hasKid` is false with no per-URL cooldown. Random `kid` spam triggers unbounded outbound fetches to Clerk JWKS. *Fix:* Track `lastMissRefreshAt` per URL and throttle refreshes to at most once per 30 s.
- **Pass — Query-string JWT rejection:** `extractBearerOrSessionToken` only reads `Authorization: Bearer ...` and the `__session` cookie. Never accepts query params.

### 2. Session Lifecycle, Revocation & Account Takeover (`authService.ts`, `webhookService.ts`)
- **P1 — `session.revoked` / `session.removed` are no-ops:** [webhookService.ts:183-186](file:///Users/abby/Flipbook/worker-api/src/service/webhookService.ts#L183-L186) only sets `outcome = 'session_revoked_logged'`. *Fix:* Write a short-TTL revocation marker (`revoked_sid:${sid}`, 5 min TTL) in `CACHE_KV` / `caches.default` and check it in `requireClerkAuth` / `optionalClerkAuth`.
- **P1 — `invalidateUserAuthCache` gated on `if (processed && kv)`:** [webhookService.ts:212-218](file:///Users/abby/Flipbook/worker-api/src/service/webhookService.ts#L212-L218) skips cache invalidation if `kv` is undefined even though `authService` now uses `caches.default`. *Fix:* Remove `&& kv` from the guard.
- **P1 — `DELETE /api/auth/account`:** Revoke active Clerk sessions via Clerk Backend API in `ctx.waitUntil` and revoke all API keys owned/created by the user (in personal + enterprise memberships).

### 3. Cookie Security, CSRF & CORS (`corsSecurity.ts`, `clerkAuth.ts`, `sharingHandler.ts`)
- **P0 — Missing CSRF protection on `__session` cookie mutations:** When `Authorization: Bearer` is absent and auth comes from `__session`, `POST`/`PUT`/`PATCH`/`DELETE` requests are not validated against `Origin` / `Sec-Fetch-Site`. *Fix:* Reject cookie-authenticated state-changing requests whose `Origin` is missing/not in `allowedOrigins` (including `Origin: null`) or whose `Sec-Fetch-Site` is `cross-site`.
- **P0 — Passcode unlock cookie not bound to `passcode_hash`:** [sharingHandler.ts:66-98](file:///Users/abby/Flipbook/worker-api/src/http/handlers/sharingHandler.ts#L66-L98) signs only `share:${token}` with `Max-Age=43200`, and falls back to `'dev-ephemeral-share-secret'` when `shareCookieSecret` is empty. Changing a share's passcode leaves existing unlock cookies valid for 12 hours! *Fix:* Require `shareCookieSecret` in prod (fail closed), and HMAC-bind `share:${token}:${passcodeFingerprint}` (first 16 hex chars of SHA-256 of `passcode_hash`).
- **P1 — CORS & `no-store` gaps:** [corsSecurity.ts:34-43](file:///Users/abby/Flipbook/worker-api/src/http/middleware/corsSecurity.ts#L34-L43) omits `/api/v1/auth` and `/api/orgs` from `private, no-store`, omits `Pragma: no-cache`, and only sets `Vary: Origin` when origin matches. *Fix:* Always set `Vary: Origin` on API responses, add `Pragma: no-cache` alongside `private, no-store`, and include `/api/v1/auth` and `/api/orgs`.

### 4. Edge Router, CSP & Header Hardening (`workers/edge-router.ts`)
- **Pass (fixed in prior pass):** [edge-router.ts:350-360](file:///Users/abby/Flipbook/workers/edge-router.ts#L350-L360) strictly validates `allowedEmbedOrigins` against `/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/` before building `frame-ancestors`, and `generateOpenGraphHtml` escapes all dynamic values via `escapeHtml`.
- **P2 — Add `Strict-Transport-Security`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, and `X-Frame-Options: SAMEORIGIN` on non-embed HTML responses** in `applySecurityHeaders`.

### 5. Brute-Force, Enumeration & Abuse Defenses (`rateLimit.ts`, `util/crypto.ts`)
- **Pass:** `getClientIp` prefers `cf-connecting-ip` first. Constant-time comparison (`constantTimeEqual`) is used for unlock cookies and HMACs. KV 5-failure/15 m passcode lockout protects against brute force.
- **P2:** Ensure `getClientIp` does not fall back to client-supplied `x-forwarded-for` in production (only trust `cf-connecting-ip` on Cloudflare Workers).

### 6. Frontend Auth, Token Hygiene, XSS & Open Redirects (`frontend/src/`)
- **Pass:** Zero Clerk JWTs or plaintext `fv_live_...` API keys are stored in `localStorage`/`sessionStorage`. `QrStudioTab.tsx:140-149` properly calls `escapeHtml(...)` and sets `win.opener = null`.
- **P2 — Open-redirect hardening:** [SignInPage.tsx:12-20](file:///Users/abby/Flipbook/frontend/src/features/auth/pages/SignInPage.tsx#L12-L20) (and `SignUpPage.tsx`) check `rt.startsWith('/') && !rt.startsWith('//')` — reuse [sanitizeRedirectPath](file:///Users/abby/Flipbook/frontend/src/utils/safeUrl.ts#L1-L6) (`/^\/[^/\\]/`) to also block `/\` backslash redirects.
- **P2 — `signOut()` cleanup:** Ensure `switchWorkspaceAndResetCaches` / `setActiveWorkspaceId(null)` clears `flipverse.activeWorkspaceId` and `memFlipbooksCache` on logout.

### 7. Secrets, Error Leakage & Supply-Chain Hygiene
- **Pass:** `recoverMiddleware` and `onError` return canonical `AppError` envelopes without stack traces or SQL messages in production. `developer_api_keys` stores only `key_hash` (SHA-256) and `key_prefix`; `GET` never exposes `key_hash`.

---

## Prioritized 3-Batch Remediation Plan (Stage 2)

| Batch | Scope | Key Fixes |
| :--- | :--- | :--- |
| **Batch 1 — JWT, Session Revocation & Clerk Sync** | `verifier.ts`, `clerkAuth.ts`, `webhookService.ts`, `crypto.ts` | Pin `algorithms: ['RS256']`, strict `azp` enforcement when `authorizedParties` configured, throttle JWKS `kid`-miss refresh (30 s cooldown), wire `session.revoked`/`session.removed` short-TTL revocation markers, fix `invalidateUserAuthCache` guard (remove `&& kv`), trust `cf-connecting-ip` strictly in prod |
| **Batch 2 — Cookies, CSRF, CORS & Edge Headers** | `corsSecurity.ts`, `sharingHandler.ts`, `workers/edge-router.ts` | CSRF `Origin` / `Sec-Fetch-Site` validation on cookie-auth mutations, bind unlock cookie HMAC to `passcode_hash` fingerprint (fail closed if secret empty in prod), always set `Vary: Origin`, `Pragma: no-cache`, add `/api/v1/auth` + `/api/orgs` to `no-store`, add HSTS + COOP + non-embed `X-Frame-Options` in `edge-router.ts` |
| **Batch 3 — Frontend Redirect Hygiene & Security Test Suite** | `SignInPage.tsx`, `SignUpPage.tsx`, `worker-api/tests/authSecurityHardening.test.ts` | Reuse `sanitizeRedirectPath` in `SignInPage`/`SignUpPage`, add comprehensive security regression suite testing JWT alg confusion, omitted `azp`, JWKS `kid`-miss throttle, revoked session replay, CSRF cross-origin cookie mutation, passcode-change cookie invalidation, CSP injection, OG XSS, and open redirect |

**Verification Gate (per batch):** `worker-api` typecheck + Vitest, `frontend` typecheck + build (Batch 3), `wrangler deploy --dry-run` (both configs), zero-comment check on `worker-api/src/` and `workers/`.
