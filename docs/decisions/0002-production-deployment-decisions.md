# Decision Record 0002: Free-Tier Production Deployment, Queues & Security Gating

**Date:** 2026-11-26  
**Status:** Implemented (Pending Cloud Host Secrets & Owner Sign-Off for Pilot Onboarding)  
**Phase:** Phase 10 — Production Deployment

---

## 1. Context

Phase 10 moves **Tany** onto free-tier cloud infrastructure without adding paid SaaS dependencies, while keeping local Docker development identical and protecting strict rate-limit/command quotas on Redis and serverless Postgres.

## 2. Decisions

### A. Managed Data Stores: Neon PostgreSQL + Upstash Redis
- **PostgreSQL (Neon Free Tier):** Provisioned project `plain-poetry-49736078` (`production` branch), requiring `sslmode=require` (or `verify-full`) in `NODE_ENV=production`.
  - Pooled connections (`DATABASE_URL`) pass `prepare: false` to `postgres.js` for PgBouncer transaction pooling compatibility (`src/db/client.ts`).
  - Schema migrations (`src/db/migrate.ts` & `drizzle.config.ts`) prefer `DATABASE_URL_UNPOOLED` for direct DDL execution.
- **Redis (Upstash Free Tier):** Enforces `rediss://` TLS connections in production (`src/config/env.ts`, `src/platform/redis.ts`). Measured rate-limit/anomaly Lua checks consume 1 Redis command per API check (`docs/benchmarks/phase-10-upstash-measurement.md`).

### B. Background Jobs: `JobRunner` (`postgres` Default + `qstash` Option) Instead of BullMQ
- **Problem:** BullMQ workers continuously poll Redis streams/keys (`BRPOPLPUSH`/`ZRANGEBYSCORE`), risking rapid exhaustion of Upstash's 10k commands/day free tier under idle load.
- **Decision:** Implemented `JobRunner` (`src/platform/job-runner.ts`) supporting:
  - `postgres` (default for `NODE_ENV=production` MVP): `background_jobs` table (`0024_thick_bug.sql`) claimed atomically via `FOR UPDATE SKIP LOCKED` with zero Redis commands.
  - `qstash`: Signed HTTP push execution via `@upstash/qstash` targeting `POST /api/v1/internal/jobs`.
  - `memory`: Zero-dependency synchronous/async test runner for unit tests.

### C. OpenAPI Protection & Secrets Hygiene in Production
- **Decision:** `/docs` and `/openapi.json` are disabled by default when `NODE_ENV=production` (`isApiDocsEnabled()` returns `false` unless `ENABLE_API_DOCS=true` is explicitly set).
- Startup `src/config/env.ts` validation fails fast in production if `BETTER_AUTH_SECRET`, `PII_ENCRYPTION_KEY`, `QR_SIGNING_SECRET` retain development placeholders, if `MESSAGING_PROVIDER=baileys`, or if `CORS_ORIGINS` is blank/wildcard (`*`).
- Unquoted `.env.production.local` variables stay git-ignored and are verified cleanly with `docker compose -f docker-compose.prod.yml config`.

### D. Hosting, CI/CD, Monitoring & Smoke Suite
- **Compiled Production Entrypoint:** `tsconfig.build.json` + `tsc-alias` emits runnable `dist/server.js` and `dist/db/migrate.js` with `node:22-alpine` multi-stage `Dockerfile` and idempotent `SIGTERM`/`SIGINT` shutdown (`src/server.ts`).
- **Hosting Blueprints:** `render.yaml` (Render free staging with `/api/v1/health`) and `docker-compose.prod.yml` (Oracle Cloud Always Free VM with bounded Docker log rotation `max-size: 10m`, `max-file: 3`).
- **Observability:** `@sentry/node` (`src/platform/sentry.ts`) activates only when `SENTRY_DSN` is non-empty, strips PII before transmission, captures only `>= 500` server errors, and uses `tracesSampleRate: 0` by default. External pings via `.github/workflows/uptime-monitor.yml`.
- **Verification & Smoke Flow:** `npm run test:smoke` (`src/platform/smoke-client.ts`, `scripts/smoke-deploy.ts`) exercises `health -> register -> signIn -> brand -> createProgram -> publishProgram -> join -> lookupCard -> stamp -> walletLink -> analytics` and optional `/docs` `404` assertion.

## 3. Open Owner Actions
- Configure GitHub Actions deployment secrets (`NEON_API_KEY`, `NEON_PROJECT_ID`, `RENDER_DEPLOY_HOOK_URL`, SSH host keys, `SENTRY_DSN`) per `docs/operations/deploy-and-rollback-runbook.md`.
- Complete first live cloud host deploy and grant sign-off to onboard pilot shops (`docs/operations/pilot-onboarding-checklist.md`).
