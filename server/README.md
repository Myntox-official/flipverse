<div align="center">
  <img src="../docs/assets/flipverse-logo.svg" alt="Flipverse" width="320" />
</div>

# Flipverse Backend API (`flipbook-saas-server`)

The Express REST API (`67` TypeScript modules exposing `114` route handlers), RBAC policy engine, Razorpay subscription orchestrator, and webhook processor for **Flipverse**, powered by **Node.js**, **Express 4.21**, **TypeScript 5.6**, **Zod 4**, **Clerk JWKS verification**, and **Supabase PostgreSQL**.

---

## Middleware & Route Architecture

![Flipverse Backend API & Middleware Architecture](../docs/diagrams/flipverse-backend-api.svg)

*Interactive viewer: [Backend API Architecture (Archify)](../docs/diagrams/flipverse-backend-api.html) · [Billing & Share Sequence (Archify)](../docs/diagrams/flipverse-billing-share.html)*

## Request, Billing & Share Flow

![Flipverse Billing Upgrade & Share Access Sequence](../docs/diagrams/flipverse-billing-share.svg)

---

## Architecture Highlights

- **Environment Bootstrap (`src/config/loadEnv.ts`):** Loads `server/.env` synchronously before service initialization when `NODE_ENV !== 'test'`, keeping automated test suites completely isolated from live database credentials.
- **Clerk JWT & RBAC Middleware (`src/middleware/accessControl.ts`):**
  - Verifies Bearer tokens via Clerk JWKS (`src/lib/authTokens.ts`).
  - Hydrates user `plan`, `role`, `isSuspended`, quotas, and billing status from Supabase `public.profiles` (`src/repositories/userRepository.ts`), falling back to `data/rbac-store.json` only when Supabase is unconfigured or unreachable (with explicit error logging in `src/db/client.ts`).
  - Attaches multi-tenant organization context via `x-org-id`, query, body, or route parameters (`attachOrgContextForRequest`).
- **Dynamic Plans & Razorpay Subscriptions (`src/services/plans.service.ts`, `billing.service.ts`, `src/webhooks/razorpay.webhook.ts`):**
  - Reads authoritative tier pricing, limits, and Razorpay `plan_id` values from `public.plans`.
  - Verifies Checkout signatures (`RAZORPAY_KEY_SECRET`) and Webhook signatures (`RAZORPAY_WEBHOOK_SECRET`, raw body timing-safe `HMAC-SHA256`), then atomically synchronizes `plan_tier`, `role`, and `billing_status` in PostgreSQL.
- **Asset & Storage Layer (`src/integrations/r2Storage.ts`):** Uses Cloudflare R2 S3-compatible storage when `R2_*` credentials are present, with local disk fallback under `server/uploads/` guarded by `createUploadsGuardMiddleware`.

---

## API Route Inventory

| Router Module | Key Endpoints | Auth / Access |
| :--- | :--- | :--- |
| `healthRoutes.ts` | `GET /api/health`, `GET /api/plans`, `GET /api/storage/status`, `POST /api/security/verify-turnstile` | Public health/plans; `ebook:generate` for storage |
| `auth/authRoutes.ts` | `GET /api/auth/me/access`, `GET /api/auth/me`, `POST /api/webhooks/clerk` | Bearer JWT / Svix signature |
| `billing.routes.ts` | `GET /api/billing/plans`, `GET /api/billing/overview`, `POST /api/billing/subscribe`, `POST /api/billing/verify`, `POST /api/billing/change-plan`, `POST /api/billing/cancel` | Public catalog; authenticated Checkout/Plan changes |
| `webhooks/razorpay.webhook.ts` | `POST /api/webhooks/razorpay` | Raw body `x-razorpay-signature` HMAC-SHA256 |
| `flipbooks/flipbookRoutes.ts` | `GET/POST/PUT/DELETE /api/ebooks`, `/api/ebooks/bulk-delete`, `/api/ebooks/:ebookId/editor`, `PATCH .../style`, `PATCH .../publish-settings`, `PATCH .../pages`, `POST .../replace-pdf`, `PATCH .../password`, `PATCH/GET .../lead-form`, `.../leads`, `.../interactions`, `.../assets`, `/api/flipbooks/:id/analytics`, `/api/analytics/ingest`, `/api/flipbooks/:id/ai-summary`, `/api/flipbooks/:id/ai-chat` | Public showcase listing / permission-gated mutations & telemetry |
| `flipbooks/shareRoutes.ts` | `GET /api/shared/:shareToken`, `POST /api/shared/:shareToken/unlock`, `POST/GET/DELETE /api/flipbooks/:id/share-links` | Zero-login viewer resolve + RBAC quota enforcement |
| `organizations/orgRoutes.ts` | `/api/orgs` & `/api/organizations`, `.../members`, `.../members/:userId/status`, `.../audit-logs` | `org:create` / Enterprise org admin |
| `developer/developerRoutes.ts` & `developer/v1Routes.ts` | `/api/developer/keys`, `/api/developer/webhooks`, external `/api/v1/*` | Authenticated key/webhook management & bearer API key |
| `domains/customDomainRoutes.ts` | `/api/custom-domains/resolve`, `/api/flipbooks/:id/custom-domains`, `/api/custom-domains/:domain/status` | Enterprise domain mapping & Cloudflare verification |
| `uploads/uploadRoutes.ts` | `POST /api/upload`, `POST /api/uploads/presign`, `POST /api/flipbooks/:id/enqueue`, `GET /api/jobs/:jobId` | Authenticated upload & BullMQ job tracking |

---

## Configuration (`server/.env`)

See [server/.env.example](.env.example). Required variables for full database, auth, and billing functionality:

| Variable | Purpose |
| :--- | :--- |
| `PORT` | HTTP listen port (default `3001`) |
| `CLERK_SECRET_KEY` | Clerk backend secret for JWT/JWKS verification |
| `SUPABASE_URL` | Supabase project REST URL (`https://<ref>.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase `service_role` key (server-only; requires migration `022` grants on `public` schema) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay SDK credentials and webhook HMAC secret |
| `RAZORPAY_PLAN_STANDARD_*`, `RAZORPAY_PLAN_ENTERPRISE_*` | Monthly & annual Razorpay subscription plan IDs |
| `R2_*`, `CLOUDFLARE_*`, `TURNSTILE_SECRET_KEY` | Optional Cloudflare R2 storage, Workers AI, custom domains, and Turnstile CAPTCHA |

---

## Scripts & Verification

```bash
npm run dev      # Watch mode via tsx (src/server.ts)
npm run build    # Compile TypeScript to dist/
npm start        # Run production bundle (dist/server.js)
npm test         # Execute all 6 test suites sequentially
```

Included suites (`npm test`, `6 / 6` workspace suites passing):
1. `verify.ts` — Database connectivity & telemetry sanity checks
2. `e2e.test.ts` — Flipbook CRUD, password protection, duplication, analytics & lead capture
3. `security.test.ts` — Security boundary & header assertions
4. `rbac_security_suite.test.ts` — Clerk webhook provisioning, JWT tampering, quota gates & role matrix
5. `phase1_2_3.test.ts` — Schema, share access & architectural invariant checks
6. `org_rbac_invites.test.ts` — Multi-tenant organization governance & single-admin constraints

Additional standalone module suites verified under `NODE_ENV=test` (`403` total assertions across `11` test files):
- `razorpay_billing.test.ts` — Razorpay Subscriptions & RBAC integration checks (**PASS**)
- `aiService.test.ts` — Publication summary & grounded Q&A (**PASS**, `5 / 5` cases)
- `r2.test.ts` — Cloudflare R2 S3 SigV4 signing & local fallback (**PASS**, all 4 phases)
