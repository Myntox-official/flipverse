BEGIN;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_role text;

NOTIFY pgrst, 'reload schema';

COMMIT;
