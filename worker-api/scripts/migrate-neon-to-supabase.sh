#!/usr/bin/env bash
set -euo pipefail

MODE="dry-run"
FORCE="false"
DUMP_FILE=""
MIGRATIONS_DIR="worker-api/migrations"

for arg in "$@"; do
  case "$arg" in
    --execute) MODE="execute" ;;
    --dry-run) MODE="dry-run" ;;
    --force) FORCE="true" ;;
    --migrations-dir=*) MIGRATIONS_DIR="${arg#*=}" ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

NEON_URL="${NEON_DIRECT_URL:-}"
SUPABASE_URL="${SUPABASE_DIRECT_URL:-${SUPABASE_SESSION_URL:-}}"

if [[ -z "$NEON_URL" ]]; then
  echo "NEON_DIRECT_URL is required." >&2
  exit 1
fi
if [[ -z "$SUPABASE_URL" ]]; then
  echo "SUPABASE_DIRECT_URL (or SUPABASE_SESSION_URL on port 5432) is required." >&2
  exit 1
fi

for cmd in pg_dump pg_restore psql; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Missing required CLI tool: $cmd" >&2
    exit 1
  fi
done

TARGET_TABLE_COUNT="$(psql "$SUPABASE_URL" -Atqc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public';")"
echo "Mode: $MODE | Target public tables: $TARGET_TABLE_COUNT"

if [[ "$TARGET_TABLE_COUNT" != "0" && "$FORCE" != "true" ]]; then
  echo "Aborting: target public schema is not empty ($TARGET_TABLE_COUNT tables). Pass --force only if you intend to restore into an existing schema." >&2
  exit 1
fi

if [[ "$MODE" == "dry-run" ]]; then
  echo "Dry-run checks passed."
  echo "Would pre-create extensions (pgcrypto, uuid-ossp, vector) on Supabase."
  echo "Would run pg_dump --format=custom --schema=public --no-owner --no-privileges from NEON_DIRECT_URL."
  echo "Would run pg_restore --no-owner --no-privileges --exit-on-error --single-transaction into Supabase."
  echo "Would apply pending migrations from $MIGRATIONS_DIR (including 017 and 018)."
  exit 0
fi

DUMP_FILE="$(mktemp -t flipverse-neon-XXXXXX.dump)"
trap 'rm -f "$DUMP_FILE"' EXIT

echo "Pre-creating required extensions on Supabase..."
psql "$SUPABASE_URL" -v ON_ERROR_STOP=1 -c "
  CREATE EXTENSION IF NOT EXISTS pgcrypto;
  CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";
  CREATE EXTENSION IF NOT EXISTS vector;
"

echo "Dumping Neon public schema..."
pg_dump \
  --format=custom \
  --schema=public \
  --no-owner \
  --no-privileges \
  --file="$DUMP_FILE" \
  "$NEON_URL"

echo "Restoring dump into Supabase..."
pg_restore \
  --no-owner \
  --no-privileges \
  --exit-on-error \
  --single-transaction \
  --dbname="$SUPABASE_URL" \
  "$DUMP_FILE"

echo "Ensuring schema_migrations table exists..."
psql "$SUPABASE_URL" -v ON_ERROR_STOP=1 -c "
  CREATE TABLE IF NOT EXISTS public.schema_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  );
"

for file in "$MIGRATIONS_DIR"/017_*.sql "$MIGRATIONS_DIR"/018_*.sql; do
  if [[ -f "$file" ]]; then
    base="$(basename "$file")"
    applied="$(psql "$SUPABASE_URL" -Atqc "SELECT EXISTS (SELECT 1 FROM public.schema_migrations WHERE filename = '$base');")"
    if [[ "$applied" != "t" ]]; then
      echo "Applying migration $base..."
      psql "$SUPABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
      psql "$SUPABASE_URL" -v ON_ERROR_STOP=1 -c "INSERT INTO public.schema_migrations (filename) VALUES ('$base') ON CONFLICT (filename) DO NOTHING;"
    else
      echo "Skipping already applied migration $base."
    fi
  fi
done

echo "Checking sequence values..."
psql "$SUPABASE_URL" -v ON_ERROR_STOP=1 -Atqc "
  SELECT sequencename || '=' || COALESCE(last_value::text, 'NULL')
  FROM pg_sequences
  WHERE schemaname = 'public'
  ORDER BY sequencename;
"

echo "Neon to Supabase migration completed."
