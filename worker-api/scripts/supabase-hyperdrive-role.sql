-- Run manually in Supabase SQL Editor as postgres superuser to create a dedicated
-- backend login role for Cloudflare Hyperdrive.
-- Replace CHANGE_ME_STRONG_PASSWORD before running.
--
-- IMPORTANT RLS NOTE:
-- Migrations 001-018 enable ROW LEVEL SECURITY across every table in public so that
-- Supabase PostgREST roles (anon, authenticated) are fully locked out (zero privileges,
-- zero policies). Backend API code (worker-api / server-go) enforces workspace tenant
-- isolation and RBAC inside withWorkspaceTx transactions.
--
-- Because unauthenticated/public routes (guest catalog, public share resolution,
-- analytics ingest, webhooks, custom domain resolution) query tables without an
-- app.current_user_id session value, this backend Hyperdrive role uses BYPASSRLS
-- (matching Neon's neondb_owner behavior) while anon/authenticated remain deny-all.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'flipverse_app') THEN
    CREATE ROLE flipverse_app
      WITH LOGIN
      PASSWORD 'CHANGE_ME_STRONG_PASSWORD'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      BYPASSRLS;
  ELSE
    ALTER ROLE flipverse_app WITH BYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO flipverse_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO flipverse_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO flipverse_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO flipverse_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO flipverse_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO flipverse_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO flipverse_app;

-- Alternatively, Hyperdrive may connect directly using Supabase's backend `postgres`
-- role after 018_supabase_hardening.sql revokes all privileges from anon/authenticated.
--
-- Hyperdrive connection string format (Direct, port 5432, caching disabled):
-- postgresql://flipverse_app:CHANGE_ME_STRONG_PASSWORD@db.<project-ref>.supabase.co:5432/postgres
