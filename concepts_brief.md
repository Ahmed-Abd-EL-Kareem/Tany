# Tany — Production Readiness & Audit Remediation (Synthesized Brief)

- **Author:** Ahmed-Abd-EL-Kareem
- **Date:** 2026-11-27

## Overview

Tany is a multi-tenant loyalty and digital stamp platform built with Node.js, Express, TypeScript, Better Auth, and Drizzle ORM on PostgreSQL. A comprehensive multi-lens audit of the 27 issues in `docs/TANY_REPO_AUDIT_AND_FIX_PLAN.md` and `docs/TANY_PRODUCTION_READINESS_ISSUES_AND_FIX_PLAN.md` identified critical security vulnerabilities (fail-open authorization, branch leaks, staff limit bypasses), reliability flaws (background job starvation, campaign duplicate dispatches, deceptive fake providers), and CI/CD deployment failure risks.

The objective of this remediation is to convert the backend into a strictly fail-closed, multi-tenant resilient system with verified container rollback, durable job processing, and truthful provider semantics, while avoiding speculative architectural over-engineering.

---

## Analysis

### 1. Inverted Dependency: CI/CD & Migration Safety Must Precede Schema Changes

- **The Risk:** Batch 1 was originally scheduled to implement fail-closed authorization and schema migrations (`businesses.timezone`). However, in CI, `npm run db:migrate` is currently a silent no-op due to `NODE_ENV=test` in `src/db/migrate.ts` (Issue E2). Furthermore, `.github/workflows/deploy.yml` has syntax errors evaluating secrets in `if:` statements (TNY-015), the container rollback script checks the wrong container name (`tany-api-api-1` instead of `docker compose ps -q api`, TNY-016), and Neon recovery branches are ignored with `|| true` (TNY-018).
- **Resolution:** Re-sequence the execution so that CI/CD workflow syntax, migration execution verification, Node 22 container alignment, and container rollback discovery are resolved in **Batch 1 (Safety Baseline)**. No schema migrations or production auth policies may be deployed before CI proves it executes migrations and rollback is verified.

### 2. Owner Lockout Hazard & Mandatory Staff Profile Boundaries

- **The Risk:** In `src/modules/auth/register-business.ts`, business registration creates an `owner` member but does not create a `staff_profiles` row. If a global check mandates staff profiles and returns 403, 100% of business owners will be locked out of their shops immediately upon deployment. Additionally, legacy managers and employees without profiles would face instant lockout.
- **Resolution:**
  1. The mandatory staff profile requirement applies **strictly to `manager` and `employee` roles**. Owners (`role === 'owner'`) and superadmins are explicitly exempted by role policy.
  2. A data migration backfill will run alongside schema updates to ensure any existing manager or employee without a profile receives a default profile, preventing unhandled production lockouts.
  3. Differentiate between unassigned staff (`branchIds: []`, which returns 200 with an empty workspace / pending branch setup view) and deactivated/unauthorized staff (which returns 403 Forbidden with structured error code `STAFF_DEACTIVATED` or `STAFF_PROFILE_MISSING`).

### 3. Avoiding Speculative Outbox Over-Engineering (YAGNI & ACID Reuse)

- **The Risk:** The original proposal suggested introducing an `outbox_events` table, an outbox poller daemon, and abstract external queue broker adapters. In a single-database PostgreSQL architecture, running an outbox table that simply relays into `background_jobs` creates redundant polling bloat, double writes, and connection pool starvation on serverless Neon PostgreSQL.
- **Resolution:**
  1. **Direct Atomic Enqueue:** In `src/modules/campaigns/service.ts`, execute recipient creation, campaign status update to `'sending'`, and job enqueue to `background_jobs` inside a **single `defaultDb.transaction()`**. This guarantees ACID atomicity with zero orphaned campaigns and requires no extra outbox tables.
  2. **Chunked Recipient Claims with `SKIP LOCKED`:** In `src/modules/campaigns/worker.ts`, update recipient status to include `'processing'` and `'awaiting_manual_action'`. Workers claim recipients in batches of 50 via atomic CTE queries (`UPDATE ... WHERE id IN (SELECT id ... LIMIT 50 FOR UPDATE SKIP LOCKED)`), eliminating single-row N+1 locking.
  3. **Adaptive Job Polling on Neon:** To prevent destroying Neon compute auto-suspend and exhausting connection pools, the background job runner will use adaptive backoff (1s when active, backing off to 15s–30s when idle) and run on a dedicated connection pool capped at `max: 2`.

### 4. Middleware Request Latency & Consolidated Authorization

- **The Risk:** Querying business status, membership, staff profile, and branches sequentially in `resolveTenantContext` adds 4–6 un-cached SQL round-trips to _every single HTTP request_, multiplying DB load to 800–1200 QPS under peak traffic.
- **Resolution:**
  1. Delete dangerous fail-open `catch` blocks and all-branch fallback queries.
  2. Consolidate tenant context lookup into a single optimized JOIN query fetching business status, timezone, membership role, and staff profile simultaneously.
  3. Enrich 403 Forbidden error responses and logs with structured metadata (`businessId`, `userId`, `reason: 'STAFF_PROFILE_MISSING' | 'BRANCH_NOT_ASSIGNED'`) so on-call engineers can triage rejections without database queries.

### 5. Timezone Policy & Native Date Invariants

- **The Risk:** Hardcoding static hour offsets (e.g. UTC+2) breaks during Egyptian Daylight Saving Time (reinstated in 2023, shifting between UTC+2 and UTC+3). Accepting arbitrary timezone strings without validation risks unhandled `RangeError` exceptions in Node 22's `Intl.DateTimeFormat`.
- **Resolution:** Add `businesses.timezone` (text, default `'Africa/Cairo'`, non-null). Enforce IANA timezone validation via Zod using `Intl.supportedValuesOf('timeZone')`. Calculate local day boundaries via native `Intl` and translate them to UTC range boundaries for database queries (`WHERE created_at >= $startUtc AND created_at < $endUtc`).

### 6. Truthful Providers Without Monolith Boot Kill-Switches

- **The Risk:** Disallowing fake providers must not turn optional third-party integrations into single points of failure that crash the entire application at boot if credentials (such as Google Wallet RSA keys or Cloudinary keys) are omitted.
- **Resolution:**
  1. Core infrastructure (`JOB_RUNNER_BACKEND=memory` in production) fails fast at server startup.
  2. Optional external integrations (Google Wallet, Cloudinary) soft-disable cleanly if unconfigured: rather than returning fake URLs or crashing the server, endpoints attempting to use unconfigured providers return HTTP 503 `PROVIDER_NOT_CONFIGURED`.
  3. Manual WhatsApp messages return status `awaiting_manual_action` and do not increment successful delivery counters until confirmed. Rename Baileys to `WahaProvider` and restrict to development.

### 7. Deployment Rollback & Expand/Contract Schema Safety

- **The Risk:** If a database migration runs before a container deployment, and the container fails health checks and rolls back to the previous image, the previous image will crash if the migration introduced breaking schema changes.
- **Resolution:** All migrations across the batches must strictly follow the Expand/Contract pattern (new columns nullable or with explicit defaults, no column renames, no table drops in the same release). Container rollback discovery is corrected using `docker compose -f docker-compose.prod.yml ps -q api`.

---

## Goals vs. Non-Goals

- **In-Scope Goals:**
  - Full remediation of all 7 repo audit issues (E1–E7) and all 20 production readiness issues (TNY-001–TNY-020).
  - 100% fail-closed authorization across tenants, branches, and staff.
  - Zero circular dependencies (`npx madge --circular` = 0).
  - Durable background job leases, stale-lock recovery, and atomic campaign recipient claiming.
  - Truthful provider states and elimination of silent fake providers in production.
  - CI migration execution and verified GitHub Actions deployment/rollback workflows.
  - Full test suite passing (unit, integration, lint, typecheck, build).

- **Out-of-Scope Non-Goals:**
  - Paid third-party accounts (Apple Developer Program $99/yr, Meta verified business phone numbers, Paymob merchant fees).
  - Redundant two-stage queue architectures (Kafka/RabbitMQ outbox pollers) prior to an actual external queue broker requirement.
  - Frontend client UI rewrites (scope is limited to backend API, database, Docker, and CI/CD).

---

## Alternatives Weighed

1. **Standalone Outbox Table & Daemon vs. Atomic Enqueue into `background_jobs`:**
   - _Rejected:_ Standalone outbox table introduces unnecessary polling latency, duplicate worker daemons, and connection churn on serverless Neon.
   - _Adopted:_ Single `db.transaction()` inserting recipients and the `background_jobs` row atomically.
2. **Crash App at Boot on Missing Optional Provider Keys:**
   - _Rejected:_ Makes Google Wallet or Cloudinary downtime a kill-switch for basic merchant stamping and card operations.
   - _Adopted:_ Soft-disabled state returning 503 `PROVIDER_NOT_CONFIGURED` on provider-specific endpoints.
3. **Deploying Authorization & Schema Changes Before CI/CD Fixes:**
   - _Rejected:_ Risks deploying broken migrations with a non-functional rollback mechanism.
   - _Adopted:_ Promoting CI/CD, migration verification, and Docker Node 22 fixes to Batch 1.

---

## Key Decisions & Staging for Next Steps

The remediation roadmap is re-sequenced into 6 strictly ordered, testable batches:

### Batch 1: CI/CD Pipeline, Migration Execution & Container Rollback Baseline

- **Issues:** E1, E2, E6, TNY-015, TNY-016, TNY-017, TNY-018, TNY-019.
- **Deliverables:**
  - Fix `src/db/migrate.ts` entrypoint check (`import.meta.url === pathToFileURL(process.argv[1]).href`).
  - Upgrade Dockerfile to `node:22-alpine`, set `package.json` engines `>=22.12`.
  - Fix `.github/workflows/deploy.yml` secrets context syntax, dynamic Compose container discovery for rollback, and mandatory Neon recovery branch assertion.
  - Update `docker-compose.yml` to run migrations or depend on migration service.
- **Exit Gate:** CI runs `db:migrate` and asserts tables exist; container builds and passes health check on Node 22; deploy workflow passes syntax validation.

### Batch 2: Fail-Closed Authorization & Stamp Hardening

- **Issues:** TNY-001, TNY-002, TNY-003, TNY-004, TNY-005.
- **Deliverables:**
  - In `src/middleware/auth.ts`: delete fail-open try/catch; require active `staff_profiles` for `manager` and `employee`; explicitly exempt `owner` and `superadmin`.
  - In `src/modules/stamps/service.ts`: enforce unconditional `branchIds.includes(input.branchId)` for non-owners; require active staff profile for employee stamp issuance.
  - Schema migration: add `businesses.timezone text NOT NULL DEFAULT 'Africa/Cairo'`; add IANA timezone validation with `Intl.supportedValuesOf('timeZone')`.
  - Data backfill: ensure existing managers/employees have default staff profiles.
  - Enriched error logging with tenant and user context on 403s.
- **Exit Gate:** Unit and integration tests verify: non-owners with empty branch lists are rejected; missing staff profiles return 403; database errors fail closed; owners can operate without staff profiles.

### Batch 3: Background Jobs & Atomic Campaign Dispatches

- **Issues:** TNY-006, TNY-007, TNY-008, TNY-009.
- **Deliverables:**
  - In `src/platform/job-runner.ts`: update claim query to reclaim abandoned jobs (`status = 'processing' AND locked_at < NOW() - INTERVAL '5 minutes'`); add adaptive exponential polling backoff (1s to 30s); route worker queries through dedicated pool (`max: 2`).
  - Forbid `JOB_RUNNER_BACKEND=memory` when `NODE_ENV=production` in `src/config/env.ts`.
  - In `src/modules/campaigns/service.ts`: wrap recipient insertion and campaign job enqueue into an atomic `db.transaction()`.
  - In `src/modules/campaigns/worker.ts`: expand status enum to include `'processing'` and `'awaiting_manual_action'`; claim recipients in batches of 50 via `LIMIT 50 FOR UPDATE SKIP LOCKED`.
- **Exit Gate:** Crash-recovery test confirms abandoned jobs are reclaimed; concurrent workers never claim duplicate recipients; production refuses in-memory backend.

### Batch 4: Truthful External Providers & Messaging Semantics

- **Issues:** TNY-010, TNY-011, TNY-012, TNY-013, TNY-014.
- **Deliverables:**
  - In `src/modules/wallet/index.ts` and `src/platform/storage.ts`: eliminate silent fake providers in production. If unconfigured in production, return 503 `PROVIDER_NOT_CONFIGURED`.
  - In `src/modules/messaging/providers/manual.ts`: return status `awaiting_manual_action` for generated `wa.me` links without incrementing delivery counters.
  - Rename Baileys provider to `WahaProvider` and restrict to development.
  - Add basic WhatsApp Cloud API configuration error handling and rate-limiting backoff.
- **Exit Gate:** Unit tests verify production never returns fake Cloudinary URLs or fake Wallet passes; manual WhatsApp campaigns do not count links as delivered.

### Batch 5: Architecture Boundaries & Cycle Removal

- **Issues:** E3, E4, E5, E7, TNY-020.
- **Deliverables:**
  - Break 4 circular dependencies between `branches`, `programs`, `staff`, and `subscriptions/limits-enforcer.ts` by extracting `PlanLimitChecker` interface into `src/platform/plan-limits.ts`.
  - Decouple unit tests in `tests/unit/platform/security.test.ts` from live Postgres/Redis.
  - Remove `Origin` header from smoke test client or configure CORS.
  - Verify `drizzle-kit` dev dependency exclusion in production Docker image.
  - Document role model precedence between Better Auth and staff profiles.
- **Exit Gate:** `npx madge --circular --extensions ts src` returns 0; unit tests pass offline with Docker services stopped.

### Batch 6: Full Verification & Release Assurance

- **Deliverables:**
  - Run full suite: format check, lint, typecheck, build, unit tests, integration tests, migration verification, OpenAPI generation, and Docker build.
  - Deliver comprehensive completion report with test evidence.
