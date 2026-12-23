-- ============================================================================
-- Clerk <-> Neon Zero-Drift Auth Sync, Idempotency Ledger & Audit Hardening
-- ============================================================================

BEGIN;

-- 1. Profiles: Clerk identity ownership metadata & soft-delete safe email index
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS clerk_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;

DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_active_lower_email
    ON public.profiles (lower(email))
    WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> '';
EXCEPTION WHEN unique_violation THEN
  CREATE INDEX IF NOT EXISTS idx_profiles_active_lower_email
    ON public.profiles (lower(email))
    WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> '';
END $$;

-- 2. Workspaces: Clerk Organization ID mapping (for organization.* webhooks & reconcile)
ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS clerk_org_id text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_workspaces_clerk_org_id
  ON public.workspaces (clerk_org_id)
  WHERE clerk_org_id IS NOT NULL AND deleted_at IS NULL;

-- 3. Webhook Idempotency Ledger: payload hash, status, entity tracking, and timestamps
ALTER TABLE public.processed_webhook_events
  ADD COLUMN IF NOT EXISTS clerk_entity_id text,
  ADD COLUMN IF NOT EXISTS payload_hash text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'processed',
  ADD COLUMN IF NOT EXISTS error_message text,
  ADD COLUMN IF NOT EXISTS received_at timestamptz NOT NULL DEFAULT now();

-- 4. Immutable Audit Trail: Svix correlation, sync source, and target user
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS svix_id text,
  ADD COLUMN IF NOT EXISTS sync_source text,
  ADD COLUMN IF NOT EXISTS target_user_id text;

CREATE INDEX IF NOT EXISTS idx_audit_logs_svix_id
  ON public.audit_logs (svix_id)
  WHERE svix_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_sync_source
  ON public.audit_logs (sync_source, created_at DESC)
  WHERE sync_source IS NOT NULL;

COMMIT;
