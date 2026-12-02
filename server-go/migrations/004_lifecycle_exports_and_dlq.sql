-- Migration 004: Production Lifecycle, Optimistic Locking, Dead-Letter Webhooks, and Async Privacy Exports
-- Forward-only, idempotent Neon PostgreSQL schema hardening.

BEGIN;

ALTER TABLE public.flipbooks
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_flipbooks_deleted_at ON public.flipbooks (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_workspaces_deleted_at ON public.workspaces (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_deleted_at ON public.profiles (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.webhook_dead_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('clerk', 'razorpay', 'custom')),
  event_id text NOT NULL,
  event_type text NOT NULL DEFAULT '',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text NOT NULL DEFAULT '',
  attempts integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retrying', 'replayed', 'exhausted')),
  next_retry_at timestamptz,
  last_error_at timestamptz NOT NULL DEFAULT now(),
  replayed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_dlq_status_retry
  ON public.webhook_dead_letters (status, next_retry_at, created_at DESC);

CREATE TABLE IF NOT EXISTS public.privacy_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'expired')),
  object_key text,
  file_bytes bigint NOT NULL DEFAULT 0,
  checksum_sha256 text,
  payload_json jsonb,
  error_message text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_privacy_exports_user_created
  ON public.privacy_exports (user_id, created_at DESC);

COMMIT;
