# Flipverse Go Backend (`server-go`)

Production **Go 1.26** REST API, Neon PostgreSQL migrator, multi-tenant RBAC engine, and lifecycle workers for **Flipverse**.

---

## Architecture & Package Layout

![Flipverse Go Backend API & Service Architecture](../docs/diagrams/flipverse-backend-api.svg)

*Interactive viewers: [Go Backend API (Archify)](../docs/diagrams/flipverse-backend-api.html) · [Neon Database ERD (Archify)](../docs/diagrams/flipverse-database-erd.html) · [Platform Architecture (Archify)](../docs/diagrams/flipverse-architecture.html)*

```text
server-go/
├── cmd/
│   ├── api/                 # HTTP server entrypoint, dependency wiring & graceful shutdown
│   └── migrate/             # Advisory-locked SQL migrator (tracks public.schema_migrations)
├── migrations/              # Forward-only Neon PostgreSQL + pgvector SQL migrations (001–005)
└── internal/
    ├── apperr/              # Canonical error codes & RFC 9457 Problem Details mapping
    ├── config/              # Layered .env/.env.local loading & startup validation
    ├── domain/              # Core models (User, Workspace, Flipbook, Invitation, ShareLink, Plans)
    ├── platform/
    │   ├── clerk/           # RS256 JWKS JWT verification (go-jose/v4) & Svix webhook validation
    │   ├── logger/          # Structured slog JSON logger + request ID context
    │   ├── postgres/        # pgx/v5 pool (Neon pooler-safe simple protocol) & TxManager
    │   └── r2/              # Cloudflare R2 S3-compatible client (aws-sdk-go-v2) + local fallback
    ├── repository/          # PostgreSQL + in-memory fallback repositories
    ├── service/             # Business logic (auth, workspaces, invitations, flipbooks, billing, privacy)
    ├── transport/http/      # chi/v5 router, middleware (auth, rate limit, security headers, CORS) & handlers
    ├── util/                # UUID validation, token generation, slugification, crypto helpers
    └── worker/              # Background CascadePurge worker for expired soft-deleted records & exports
```

---

## Key Engineering Guarantees

- **Neon Dual-Connection Model:**
  - Runtime queries (`DATABASE_URL`) use Neon's `-pooler` endpoint with `pgx.QueryExecModeExec` for PgBouncer compatibility.
  - DDL migrations (`DIRECT_DATABASE_URL` / `DATABASE_URL_UNPOOLED`) connect directly via `pgx.Connect` under advisory lock `749201847`.
- **Multi-Tenant Isolation & Concurrency:** Workspaces (`personal`, `enterprise`), 3-role membership (`admin`, `editor`, `viewer`), single-active-admin invariants, and seat-limit checks executed inside `TxManager.WithTx`.
- **Optimistic Locking:** Flipbook updates enforce `If-Match` / `version` matching and return `409 CONFLICT_STALE_VERSION` with current server version metadata.
- **Resilience & Observability:** `/healthz`, `/readyz`, `X-RateLimit-*` headers, `webhook_dead_letters` replay, and async `privacy_exports`.

---

## Commands

### Run Migrations
```bash
cd server-go && go run ./cmd/migrate
```

### Build Binaries
```bash
cd server-go
go build -o bin/api ./cmd/api
go build -o bin/migrate ./cmd/migrate
```

### Run API Server
```bash
cd server-go && ./bin/api
```

### Run Tests
```bash
# Unit & HTTP router suites
go test -C server-go -race -count=1 ./...

# Live Neon PostgreSQL end-to-end integration test
RUN_NEON_INTEGRATION=1 go test -C server-go -v -race ./internal/repository -run TestNeonEndToEnd
```

### Environment Variables
See [`server-go/.env.example`](.env.example). Both [`cmd/api/main.go`](cmd/api/main.go) and [`cmd/migrate/main.go`](cmd/migrate/main.go) automatically load `.env.local`, `.env`, `../.env.local`, and `../.env` without overriding process environment variables.
