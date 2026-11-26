CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id text,
  ip_hash text NOT NULL,
  event_type text NOT NULL CHECK (
    event_type IN (
      'clerk_webhook_user_created',
      'clerk_webhook_user_updated',
      'clerk_webhook_user_deleted',
      'passcode_verify_success',
      'passcode_verify_failed',
      'rate_limit_exceeded',
      'pdf_upload_requested',
      'pdf_upload_rejected_magic_bytes',
      'flipbook_deleted',
      'privacy_settings_changed',
      'account_deleted'
    )
  ),
  resource_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_created ON public.security_audit_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_event_created ON public.security_audit_logs(event_type, created_at DESC);

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_select_own" ON public.security_audit_logs;
CREATE POLICY "audit_logs_select_own"
  ON public.security_audit_logs FOR SELECT
  TO authenticated
  USING ((select auth.jwt()->>'sub') = user_id);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Security Audit Logs are strictly immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable_update ON public.security_audit_logs;
CREATE TRIGGER trg_audit_logs_immutable_update
  BEFORE UPDATE OR DELETE ON public.security_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();
