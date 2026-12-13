# Tany

**Multi-tenant digital loyalty & Google Wallet platform for Egyptian local businesses.**

Tany replaces physical paper stamp cards for cafés, bakeries, and local retail shops with QR-enrolled loyalty cards stored directly in customers' Google Wallet apps, backed by ACID POS stamping, multi-branch RBAC, consent-governed campaigns, and Egyptian PDPL (Law No. 151 of 2020) privacy controls.

---

## Advanced Engineering Learnings & Architectural Insights

Building and hardening Tany from an initial greenfield service through load testing and production cloud deployment surfaced several concrete engineering lessons that shaped the system's architecture:

### 1. Eliminating Idle Polling Tax on Quota-Constrained Serverless Stores

- **Lesson:** Standard Redis-backed job queues (such as BullMQ) continuously poll sorted sets and run stalled-job Lua checks across worker loops, burning millions of Redis commands per month even when storefront traffic is idle—quickly exhausting free-tier quotas (Upstash's 500k commands/month cap).
- **Architectural Response:** Separated latency-critical atomic checks from durable background work. Rate limits, brute-force lockouts, and rapid-stamp anomaly counters execute as single-command atomic Lua scripts (`1` Redis command per request) in [redis.ts](src/platform/redis.ts), while background Wallet pass patching, retention sweeps, and campaign fan-out run behind a pluggable [JobRunner](src/platform/job-runner.ts) (`PostgresJobRunner` using PostgreSQL `FOR UPDATE SKIP LOCKED` at zero Redis command cost, or signed HTTP push via `@upstash/qstash` to `/api/v1/internal/jobs`).

### 2. Serializing POS Hot Paths & Concurrent Enrollments Without Deadlocks

- **Lesson:** Counter checkouts retry flaky mobile/tablet requests concurrently, and two cashiers or double-tapped requests can race on the same loyalty card balance or duplicate-enroll the same phone number at signup.
- **Architectural Response:**
  - Enforced mandatory `Idempotency-Key` deduplication paired with pessimistic row-level locks (`SELECT ... FOR UPDATE` on `cards`) inside atomic Drizzle transactions so simultaneous stamp/redemption writes serialize deterministically without stamp inflation.
  - Caught PostgreSQL `23505` unique-constraint conflicts on `(program_id, customer_id)` at the service boundary in public self-enrollment so concurrent join bursts resolve idempotently instead of surfacing `500` errors.
  - Separated concurrency verification (`scripts/load-test.ts`, [phase-9-load-test-results.md](docs/benchmarks/phase-9-load-test-results.md)) into automated gates confirming `0` unhandled errors across high-concurrency join and stamping bursts.

### 3. Balancing PDPL Erasure Compliance Against Financial Ledger Integrity

- **Lesson:** Physical `DELETE` of customer rows destroys historical transaction referential integrity and silently falsifies merchant visit, redemption, and reward-liability analytics—while soft-delete alone violates data-erasure obligations under Egypt's Personal Data Protection Law (Law No. 151 of 2020).
- **Architectural Response:** Designed irreversible **field-level anonymization** (`Deleted Customer`, cryptographically random `anon_<hex>` phone identifiers, clearing consent metadata and scrubbing IP/User-Agent headers across `consent_history` and `privacy_requests`), paired with post-commit `customer.deleted` events that revoke QR card tokens (`revoked_<uuid>`) and deactivate remote Google Wallet passes (`state: INACTIVE`). Retention jobs respect explicit business/customer `legal_holds` and pending `export` requests before touching any inactive record ([0001-pdpl-compliance-and-retention.md](docs/decisions/0001-pdpl-compliance-and-retention.md)).

### 4. Fault-Isolating External Wallet & Messaging Providers From Core POS Availability

- **Lesson:** Making synchronous Google Wallet API patches or WhatsApp dispatches part of the checkout request turns upstream latency spikes or token expirations into stalled cash registers.
- **Architectural Response:** Treated Wallet pass sync (`WalletQueue`) and outbound campaign dispatches as eventually consistent outbox workflows queued strictly after database commit, with bounded exponential retries and clean degradation (`FakeWalletClient` / `manual` `wa.me` links). Additionally, risky unofficial transports (`baileys` / WAHA) and the development-only `console` provider are enforced as runtime-illegal at both environment validation and provider factory construction whenever `NODE_ENV=production`.

### 5. Modular Monolith Discipline & Serverless PostgreSQL Connection Mechanics

- **Lesson:** Domain coupling creeps in silently as module count grows (15+ domains), and serverless PgBouncer poolers (Neon) behave differently from direct TCP PostgreSQL—breaking prepared statements (`42P05`), DDL migrations, and compiled path-alias imports at container startup.
- **Architectural Response:**
  - Enforced module encapsulation statically via ESLint `no-restricted-imports` rules forbidding cross-module imports into internal `repository`, `service`, `controller`, `routes`, or `schemas` files outside each module's public `index.ts` barrel ([ARCHITECTURE.md](docs/ARCHITECTURE.md)).
  - Extracted shared plan-limit interfaces into `src/platform/plan-limits.ts` so module `limits.ts` files depend on a types-only contract rather than creating circular imports into `subscriptions/limits-enforcer.ts`. Zero circular dependencies enforced by `npx madge --circular` in CI.
  - Split pooled runtime traffic (`prepare: false` on `DATABASE_URL` in [client.ts](src/db/client.ts)) from unpooled DDL migrations (`DATABASE_URL_UNPOOLED` in [migrate.ts](src/db/migrate.ts)), and wired `tsc-alias` into `tsconfig.build.json` so compiled `dist/server.js` images boot cleanly without `tsx` overhead ([0002-production-deployment-decisions.md](docs/decisions/0002-production-deployment-decisions.md)).

### 6. Privacy-Safe Production Observability & Reversible Rollouts

- **Lesson:** Default error-reporting SDK settings frequently leak customer phone numbers, session cookies, and request bodies, while unverified production deploys without pre-migration snapshots turn schema changes into downtime events.
- **Architectural Response:** Configured `@sentry/node` ([sentry.ts](src/platform/sentry.ts)) with disabled default PII capture, regex/field scrubbing across events and breadcrumbs, `>= 500`-only exception capture, and zero trace sampling by default; paired with pre-migration Neon branch snapshots (required for production — missing credentials fail the workflow) and health-gated automatic rollback in [.github/workflows/deploy.yml](.github/workflows/deploy.yml).

### 7. Bounded Campaign Delivery & Distributed Job Fencing

- **Lesson:** Background workers that claim jobs by ID without ownership tokens can overwrite each other's state when a lease expires mid-execution. Campaign recipient claims using row `createdAt` as the stale-claim clock allow active rows to be re-claimed immediately if they were created more than five minutes before processing started.
- **Architectural Response:**
  - Added a `claimToken` fencing token to `background_jobs`. All completion/retry/failure writes are conditional on the active claim token and expected status (`processing`), so stale workers match zero rows and cannot corrupt newer claims.
  - A heartbeat timer (`renewLease`) runs while job handlers execute, extending the lease at half-interval so long-running jobs are never evicted while active.
  - Campaign `campaign_sends` rows carry `claimedAt`, `attemptCount`, `maxAttempts`, and `nextAttemptAt`. Stale claim recovery compares `claimedAt` (not `createdAt`). Permanent failures exhaust `maxAttempts` and are never re-claimed. Transient failures back off with `nextAttemptAt`.
  - The campaign service always inserts a durable outbox record in `background_jobs` inside the same database transaction that creates recipient rows — covering both PostgreSQL and QStash backends — so no campaign is ever stranded without a recoverable job.

---

## Architecture & Engineering Docs

Tany is structured as a **Modular Monolith** (`routes -> controller -> service -> repository` per domain module) in Node.js and TypeScript (`Express`, `Drizzle ORM`, `Zod`, `Better Auth`, `Vitest`).

- [ARCHITECTURE.md](docs/ARCHITECTURE.md): Module boundaries, layer contracts, tenant isolation, and domain event bus rules.
- [PROJECT_PLAN.md](docs/PROJECT_PLAN.md): Stack choices, schema overview, roles/permissions, and environment variables.
- [PROJECT_PHASES.md](docs/PROJECT_PHASES.md): Complete 11-phase roadmap (Phase 0 through Phase 10) and route summary.
- [PROJECT_RULES.md](docs/PROJECT_RULES.md): Development workflow, verification gates, and coding standards.
- [0001-pdpl-compliance-and-retention.md](docs/decisions/0001-pdpl-compliance-and-retention.md) & [0002-production-deployment-decisions.md](docs/decisions/0002-production-deployment-decisions.md): Architectural Decision Records (ADRs).

---

## Prerequisites

- **Node.js 22+** (enforced via `.nvmrc`, `.npmrc` `engine-strict=true`, and `engines >= 22.12` in `package.json`)
- **Docker & Docker Compose** (for local PostgreSQL 16 and Redis 7)

---

## Quick Start (Docker Compose)

`docker-compose.yml` provides development-safe defaults (`NODE_ENV=development`, `JOB_RUNNER_BACKEND=memory`, `EMAIL_PROVIDER=console`, `MESSAGING_PROVIDER=console`) so a fresh clone boots cleanly even before creating `.env`:

```bash
cp .env.example .env        # optional: customize local dev variables
docker compose up --build   # runs DB migrations and starts API on http://localhost:4000
```

Verify readiness with `GET http://localhost:4000/api/v1/health`. Production deployments use [docker-compose.prod.yml](docker-compose.prod.yml) with `.env.production.local` and `NODE_ENV=production`.

---

## Development Scripts

- `npm run dev`: Start local development server with watch reload (`tsx watch src/server.ts`).
- `npm run build`: Compile TypeScript via `tsconfig.build.json` and rewrite `@/*` aliases via `tsc-alias` into `dist/`.
- `npm start` / `npm run start:migrate`: Run compiled `node dist/server.js` (optionally applying migrations first).
- `npm run typecheck`: Run strict TypeScript check (`tsc --noEmit`).
- `npm run lint` / `npm run lint:fix`: Run ESLint (including module-boundary restrictions). CI enforces `--max-warnings=0`.
- `npm run format` / `npm run format:check`: Format or check code style with Prettier.
- `npm run test:unit`: Run all hermetic unit tests (`vitest run tests/unit`) — no live database or Redis required.
- `npm run test:integration`: Run full end-to-end integration test suites against test PostgreSQL/Redis (`vitest run tests/integration --fileParallelism=false`).
- `npm run test:smoke`: Run the production/staging HTTP smoke flow (`tsx scripts/smoke-deploy.ts`).
- `npm run test:load`: Run concurrency & latency benchmarks (`tsx scripts/load-test.ts`).
- `npm run openapi:export`: Deterministically regenerate root `openapi.json` from the live route registry.

---

## Environment Configuration

Copy `.env.example` to `.env` and configure required variables:

- **Databases:** `DATABASE_URL` (PostgreSQL 16; pooled URL with `sslmode=require` in production), `DATABASE_URL_UNPOOLED` (for migrations), `REDIS_URL` (`rediss://` TLS in production)
- **Auth & Security:** `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `PII_ENCRYPTION_KEY` (64-hex), `QR_SIGNING_SECRET`, `CORS_ORIGINS`, `TRUST_PROXY` (defaults to `1` for a single reverse proxy such as Render/Nginx; set to `0` if exposed directly without a trusted proxy to prevent `X-Forwarded-For` spoofing)
- **Background Jobs:** `JOB_RUNNER_BACKEND` (`memory` dev-only | `postgres` | `qstash`). Production rejects `memory`. Optional QStash: `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`
- **Cloudinary (Brand Assets):** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- **Google Wallet:** `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SA_EMAIL`, `GOOGLE_WALLET_PRIVATE_KEY`, `GOOGLE_WALLET_CLASS_PREFIX`, `GOOGLE_WALLET_CALLBACK_SECRET`
- **Messaging:** `MESSAGING_PROVIDER` (`console` dev-only | `openwa` dev-only | `waha` dev-only | `manual` | `cloudapi`). Production rejects `console`, `openwa`, `waha`, and `baileys`; requires explicit provider selection.
  - When `MESSAGING_PROVIDER=cloudapi`: `WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` are **required** in production. Optional: `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_GRAPH_API_VERSION` (default `v22.0`).
  - When `MESSAGING_PROVIDER=openwa` (dev-only self-hosted [`rmyndharis/OpenWA`](https://github.com/rmyndharis/OpenWA) gateway): set `OPENWA_BASE_URL` (e.g. `http://localhost:2785`), optional `OPENWA_API_KEY`, and `OPENWA_SESSION_ID` (default `default`). Start the optional sidecar container with `docker compose --profile whatsapp up -d`.
- **Smoke Testing:** `SMOKE_ORIGIN` — the frontend origin sent as the `Origin` header (defaults to first `CORS_ORIGINS` entry or `http://localhost:3000`). Override with `--origin <url>` CLI flag.
- **Monitoring:** `SENTRY_DSN`, `RESEND_API_KEY`, `EMAIL_FROM`

---

## Domain Subsystems

### Google Wallet Integration

- Each loyalty program maps to a Wallet Class (`${issuerId}.${classPrefix}_${programId}`), and each enrolled card maps to a Wallet Object (`${issuerId}.${classPrefix}_${cardId}`).
- Stamping, redemptions, voids, and deletions enqueue asynchronous `WalletQueue` updates with exponential backoff so POS checkout availability is unaffected if Google Wallet APIs are unreachable.

### Analytics & Fraud/Anomaly Detection

- **Endpoints (`owner` / `manager`):** `/api/v1/analytics/overview`, `/api/v1/analytics/visits`, `/api/v1/analytics/inactive-customers`, `/api/v1/analytics/staff`, `/api/v1/analytics/rewards`, and owner-only `/api/v1/analytics/branches` (Redis-cached with 60s TTL and event-driven invalidation).
- **Anomaly Detection:** Flags rapid stamping bursts and elevated void ratios per staff member via atomic Redis sliding counters.

### Multi-Tenant SaaS & Local Billing

- Supports Egypt-specific offline subscription verification (**InstaPay** & **Direct Bank Transfer**) alongside automated grace/expiry lifecycles (`active` -> `grace` -> `expired`), plan tier limit enforcement (`basic`, `pro`, `enterprise`), and audited superadmin support impersonation under `/api/v1/admin/*`.

| Method  | Path                                        | Auth Role          | Purpose                                           |
| ------- | ------------------------------------------- | ------------------ | ------------------------------------------------- |
| `GET`   | `/api/v1/plans`                             | `owner`, `manager` | List public subscription plans and feature limits |
| `GET`   | `/api/v1/subscription`                      | `owner`            | View active business subscription and usage       |
| `GET`   | `/api/v1/admin/businesses`                  | `superadmin`       | Search/filter platform merchants                  |
| `PATCH` | `/api/v1/admin/businesses/:id`              | `superadmin`       | Suspend or reactivate shop + revoke sessions      |
| `POST`  | `/api/v1/admin/businesses/:id/subscription` | `superadmin`       | Record verified InstaPay/bank transfer extension  |
| `GET`   | `/api/v1/admin/audit-logs`                  | `superadmin`       | Inspect platform-wide audit trail                 |
| `POST`  | `/api/v1/admin/impersonate/:userId`         | `superadmin`       | Start audited support impersonation session       |

### Consent-Gated Messaging, Campaigns & PDPL Compliance

- **Consent & Campaigns:** Explicit enrollment opt-in, immutable `consent_history`, zero-exception opt-out checks at both segment preview and send execution. Campaigns support `whatsapp` and `wallet` channels. WhatsApp campaigns can use **approved Meta message templates** (`templateName`, `templateLanguage`, `templateComponents`) for business-initiated messages outside the customer-service window.
- **Campaign Delivery Safety:** Each recipient row carries `attemptCount`, `maxAttempts`, `nextAttemptAt`, and `claimedAt`. Workers claim only `pending` or retryable rows whose `nextAttemptAt` is due and whose attempt count is below the limit. Permanent failures are never re-claimed. Campaign completion is gated by `hasRemainingWork()` — a campaign with any `pending` or `sending` row cannot be marked `completed`.
- **WhatsApp Webhook Security:** Delivery status updates (`sent`, `delivered`, `read`, `failed`) are HMAC-SHA256 verified against the raw request body using `WHATSAPP_APP_SECRET` (required in production). Processing is idempotent — duplicate callbacks do not change counters twice. State transitions are forward-only.
- **PDPL Privacy Operations:**
  - `POST /api/v1/public/cards/:publicId/data-request`: Customer-initiated `export` or `delete` requests (rate-limited, duplicate-guarded).
  - `GET` / `POST /api/v1/privacy/requests`: Owner-scoped request processing (structured JSON export or atomic irreversible anonymization).
  - Configurable `RetentionScheduler` (`730d` inactive customers, `365d` audit logs, `180d` message logs) honoring `legal_holds` and pending exports.
- **Security Hardening:** Strict Helmet headers, explicit production CORS allowlists, `HttpOnly` + `SameSite=Lax` (+ `Secure` in production) auth cookies, Redis brute-force lockouts, and disabled Swagger UI (`/docs` & `/openapi.json`) by default in `NODE_ENV=production`.

---

## Interactive Documentation (Local / Non-Production)

- **Swagger UI:** `http://localhost:4000/docs`
- **OpenAPI 3.0 Spec:** `http://localhost:4000/openapi.json`

_(Disabled automatically when `NODE_ENV=production` unless `ENABLE_API_DOCS=true`.)_

---

## Production Hosting, CI/CD & Operations

- **Staging Blueprint:** [render.yaml](render.yaml) (`runtime: docker`, `/api/v1/health` probe).
- **Production Container Stack:** [docker-compose.prod.yml](docker-compose.prod.yml) + [Dockerfile](Dockerfile) (`node:22-alpine`, non-root user, compiled `dist/server.js`, bounded Docker log rotation).
- **CI/CD Pipeline:** [.github/workflows/ci.yml](.github/workflows/ci.yml) runs two jobs:
  - **`quality`** (no database/Redis): `format:check`, `lint --max-warnings=0`, `npx madge --circular`, `npm audit --omit=dev --audit-level=high`, `typecheck`, and `test:unit` (hermetic).
  - **`test`** (with Postgres 16 + Redis 7 services): `db:migrate` with table-count assertion, then full integration test suite.
- **Deployment & Rollback:** [.github/workflows/deploy.yml](.github/workflows/deploy.yml) with [deploy-and-rollback-runbook.md](docs/operations/deploy-and-rollback-runbook.md). Production migrations **require** a Neon pre-migration branch snapshot (`NEON_API_KEY` + `NEON_PROJECT_ID` — missing credentials abort the workflow before touching the database). Automated health-check rollback restores the previous Docker image on failure.
- **Monitoring, Backups & Pilot Onboarding:** [monitoring-and-alerts.md](docs/operations/monitoring-and-alerts.md), [uptime-monitor.yml](.github/workflows/uptime-monitor.yml), [backup-restore-drill.md](docs/operations/backup-restore-drill.md), and [pilot-onboarding-checklist.md](docs/operations/pilot-onboarding-checklist.md).
- **Live Smoke Verification:** Run `npm run test:smoke -- --url <URL> [--origin <frontend-origin>] [--check-docs-disabled]` to validate end-to-end health, onboarding, stamping, Wallet link generation, analytics, and `/docs` gating. The `--origin` flag (or `SMOKE_ORIGIN` env) sets the `Origin` header required by Better Auth CORS validation.
