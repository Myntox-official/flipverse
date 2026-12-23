# Flipverse Cutover Runbook (Neon + Render Go → Supabase + Cloudflare Workers)

## 1. Provision Cloudflare Resources & Secrets

Create the KV namespaces (production + preview) and Hyperdrive pointing at your fresh **Supabase Direct** connection (`db.<project-ref>.supabase.co:5432`) with query caching **disabled**:

```bash
npx wrangler kv namespace create CACHE_KV
npx wrangler kv namespace create CACHE_KV --preview

npx wrangler hyperdrive create flipverse-supabase \
  --connection-string="postgresql://flipverse_app:<STRONG_PASSWORD>@db.<project-ref>.supabase.co:5432/postgres" \
  --caching-disabled=true
```

Paste the returned IDs into `worker-api/wrangler.toml`:
- `HYPERDRIVE.id`
- `CACHE_KV.id`
- `CACHE_KV.preview_id`

Upload all required production secrets to `worker-api`:

```bash
cd worker-api
npx wrangler secret put CLERK_SECRET_KEY
npx wrangler secret put CLERK_WEBHOOK_SIGNING_SECRET
npx wrangler secret put CLERK_ISSUER_URL
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY
npx wrangler secret put SHARE_COOKIE_SECRET
npx wrangler secret put ASSET_SIGNING_SECRET
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET
npx wrangler secret put WORKER_ENQUEUE_URL
npx wrangler secret put WORKER_SHARED_SECRET
npx wrangler secret put ADMIN_USER_IDS
```

## 2. Create `flipverse_app` Role & Run Neon → Supabase Sync

1. Keep the Supabase GitHub integration **OFF**.
2. In Supabase SQL Editor, run `worker-api/scripts/supabase-hyperdrive-role.sql` (after replacing `CHANGE_ME_STRONG_PASSWORD`). This creates `flipverse_app` with `BYPASSRLS` while `018_supabase_hardening.sql` locks down `anon` and `authenticated`.
3. Dry-run and execute the database sync (use Supabase's **Session pooler** on port `5432` from IPv4-only machines):

```bash
export NEON_DIRECT_URL="postgresql://..."
export SUPABASE_DIRECT_URL="postgresql://postgres.<ref>:<pass>@aws-0-<region>.pooler.supabase.com:5432/postgres"

bash worker-api/scripts/migrate-neon-to-supabase.sh --dry-run
bash worker-api/scripts/migrate-neon-to-supabase.sh --execute
npm --prefix worker-api run db:verify-parity
```

Verify zero row-count, index, trigger, RLS, or checksum mismatches.

## 3. Deploy `worker-api` & Verify Live API Parity

Deploy `worker-api` to its `workers.dev` URL before flipping edge traffic:

```bash
npm --prefix worker-api run deploy
```

Compare Render (`server-go`) and Cloudflare (`worker-api`) side by side:

```bash
GO_API_BASE_URL="https://<your-render-service>.onrender.com" \
WORKER_API_BASE_URL="https://flipverse-worker-api.<subdomain>.workers.dev" \
AUTH_BEARER_TOKEN="<clerk-jwt>" \
npm --prefix worker-api run ops:verify-api-parity
```

## 4. Atomic Production Cutover (~2-Minute Quiet Window)

> Never allow split-brain writes between Neon and Supabase.

1. Pause incoming writes briefly or pick a quiet 2-minute window.
2. Re-run `migrate-neon-to-supabase.sh --execute --force` and `npm --prefix worker-api run db:verify-parity`.
3. Update `DATABASE_URL` on `worker-pdf` (and Render `server-go` as backup) to point at Supabase.
4. Set `WORKER_API_PREFIXES = "*"` in root `wrangler.toml` and deploy the edge router:

```bash
npx wrangler deploy
```

5. Update webhook URLs in both dashboards to your Cloudflare edge domain:
   - Clerk Webhook: `https://<edge-domain>/webhooks/clerk`
   - Razorpay Webhook: `https://<edge-domain>/webhooks/razorpay`
6. Run `npx --prefix worker-api wrangler tail` and trigger a test sign-in, flipbook read, share unlock, and Clerk/Razorpay webhook.

**Instant rollback:** Set `WORKER_API_PREFIXES = ""` in root `wrangler.toml` and re-run `npx wrangler deploy`.

## 5. 7-Day Soak & Decommission Checklist

- [ ] Monitor Cloudflare Workers Observability / `wrangler tail` for zero 5xx errors and clean Hyperdrive latency
- [ ] Confirm Cron Triggers fire (`*/15 * * * *` orphan cleanup, `0 * * * *` cascade purge)
- [ ] Confirm `GET /api/webhooks/dead-letters` stays empty
- [ ] Keep Neon **read-only** and Render `server-go` scaled down for 7 days
- [ ] After 7 clean days: delete Render `server-go`, delete Neon project, and remove legacy `server-go/` and `supabase/` folders
- [ ] Optionally remove unused `@supabase/supabase-js` from `frontend/package.json` and `VITE_SUPABASE_*` env keys from `frontend/src/lib/env.ts` / `vite-env.d.ts`
