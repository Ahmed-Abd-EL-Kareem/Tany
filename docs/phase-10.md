# Phase 10 - Production deployment

**Status:** [~] in progress | **Depends on:** Phase 9 | **Modules:** none new (config, infrastructure, CI/CD)

**Goal:** live on free infrastructure, with the same code and only `DATABASE_URL` and `REDIS_URL` switched from Docker to Neon and Upstash.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### 10.1 Production config switch [Completed]
- Provisioned Neon project (`plain-poetry-49736078`, `production` branch, `neon.ts`) and Upstash Redis (`just-coral-220106.upstash.io`, `rediss://`); ran Drizzle migrations against Neon; added production SSL/TLS & secret validation in `src/config/env.ts`, Neon pooler `prepare: false` in `src/db/client.ts`, and `rediss://` TLS in `src/platform/redis.ts`.
- Unit tests: env schema accepts Neon/Upstash URL shapes, rejects `sslmode` missing in production, rejects non-TLS `redis://`, `baileys`, and dev placeholder secrets.

### 10.2 Upstash and queue verification [Completed]
- Measured live Upstash Redis command usage (`scripts/measure-upstash.ts` -> `docs/benchmarks/phase-10-upstash-measurement.md`): 1 command per Lua rate-limit/anomaly check; rejected BullMQ polling to protect Upstash free-tier command quotas; implemented `JobRunner` abstraction (`memory`, `postgres` via `background_jobs` table with `FOR UPDATE SKIP LOCKED`, and `qstash` via `@upstash/qstash` + `POST /api/v1/internal/jobs`).
- Unit tests: `JobRunner` abstraction tested across `memory`, `postgres`, and `qstash` backends + `/api/v1/internal/jobs` signature verification + env validation.
- Migration: `0024_thick_bug.sql`

### 10.3 Hosting and Docker deploy [Completed]
- Fixed production build (`tsconfig.build.json` + `tsc-alias` emitting runnable `dist/server.js`), updated `Dockerfile` (`CMD ["node", "dist/server.js"]`, `migrations` copy, `HEALTHCHECK`), added `render.yaml` (Render free staging) and `docker-compose.prod.yml` (Oracle Cloud Always Free VM), implemented idempotent graceful shutdown closing HTTP/DB/Redis once (`src/server.ts`), and documented keep-alive in `README.md`.
- Unit tests: graceful shutdown handler closes HTTP, schedulers, DB, and Redis once (`tests/unit/server/shutdown.test.ts`).

### 10.4 CI/CD and secrets [Completed]
- Updated `.github/workflows/ci.yml` (format, lint, typecheck, `build`, OpenAPI init check, unit/integration tests, Docker build check), added `.github/workflows/deploy.yml` (staging on `main`/`master`, production on `v*` tag, `dry_run` dispatch, GHCR push, pre-deploy Neon recovery branch + migration, and automatic container rollback on failed `/api/v1/health`), updated `docker-compose.prod.yml`, and documented secrets/rollback in `docs/operations/deploy-and-rollback-runbook.md`.
- Verified via local dry-run deploy checks (Prettier, ESLint, TypeScript, `build`, `docker compose -f docker-compose.prod.yml config`, compiled migration check against Neon, and YAML validation).

### 10.5 Monitoring [Completed]
- Integrated `@sentry/node` in `src/platform/sentry.ts` (initializes only when `SENTRY_DSN` is set, strict `dataCollection` PII restrictions + `beforeSend`/`beforeBreadcrumb` PII scrubbing, wired to unhandled 500s in `src/middleware/error-handler.ts` and graceful shutdown flush in `src/server.ts`), added bounded Docker log rotation (`docker-compose.prod.yml`), added `.github/workflows/uptime-monitor.yml`, and documented monitoring/alerts in `docs/operations/monitoring-and-alerts.md`.
- Unit tests: Sentry init only when DSN set, PII scrubbing config, error-handler 500-only capture, and `SENTRY_DSN` URL validation (`tests/unit/platform/sentry.test.ts`, `tests/unit/config/env.test.ts`).

### 10.6 Smoke tests and pilot checklist `[Completed]`
- Smoke script against staging and production: `src/platform/smoke-client.ts` + `scripts/smoke-deploy.ts` (`npm run test:smoke -- --url <url> [--check-docs-disabled]`), exercising health -> register -> sign-in -> brand -> program -> publish -> join -> card lookup -> stamp -> Google Wallet link -> analytics overview.
- Pilot onboarding checklist: `docs/operations/pilot-onboarding-checklist.md`.
- Unit tests: `tests/unit/platform/smoke-client.test.ts` (`smoke-client` helpers, cookie/URL parsing, happy & degraded paths).

## Routes added
None (smoke tests exercise existing routes).

## Integration / smoke suite (phase gate)
- Fresh staging deploy from CI passes the full smoke flow.
- Neon cold start and Upstash latency measured and acceptable for the stamp path.
- Restart/redeploy leaves data intact and sessions behave as designed.
- Health endpoint reflects real DB and Redis status.
- Rollback rehearsal succeeds.
- Regression: all earlier suites green in CI.

## Docs to update
OpenAPI protection in production (`/docs` gated or disabled), README (deploy and rollback runbook), `docs/decisions/`.

## Exit criteria
All 10.x steps closed, smoke suite green on staging and production, phase report sent, owner approval to onboard pilot shops.
