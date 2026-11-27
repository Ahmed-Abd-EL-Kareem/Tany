# Tany — Re-audit After Updates

Repo: https://github.com/Ahmed-Abd-EL-Kareem/Tany
Compared: `e36dff6` (first audit) → `94ed1ab` (latest `main`, 82 files / ~3,960 lines changed)
Date: 2026-11-27 · Node 22 · Postgres 16 · Redis 7

## 1. Result in one line

Most of the first audit is fixed and the app is healthy, but **one regression and three new gaps remain**. The most important is that `npm run test:smoke` now fails by default.

## 2. What I re-ran

| Check | Result |
|---|---|
| `npm ci`, format:check, typecheck, build | ✅ Pass |
| Lint | ✅ 0 errors, ⚠️ 7 warnings (`no-explicit-any`, mostly new test files) |
| Unit tests with **Postgres and Redis stopped** | ⚠️ 1121 / 1122 pass. 1 test still needs a live DB (R3) |
| Integration tests (live infra) | ✅ 142 / 142 |
| Fresh DB: `node dist/db/migrate.js` | ✅ 29 tables created |
| Server boot from compiled `dist` | ✅ |
| Smoke suite (default CORS) | ❌ fails at `signIn` (R1) |
| `madge --circular` | ⚠️ 3 cycles remain (R2) |
| Docker image build / `docker compose up` | ⛔ Not tested: the Docker daemon is not available in my sandbox |

## 3. Status of the original 7 issues

| ID | Original issue | Status | Evidence |
|---|---|---|---|
| E1 | Dockerfile on Node 20 | ✅ Fixed | `FROM node:22-alpine`, `engines >=22.12`, `.nvmrc` = 22, `.npmrc` `engine-strict=true` |
| E2 | CI migrate step was a no-op | ✅ Fixed | Entry-point check in `migrate.ts`; CI runs `node dist/db/migrate.js` and then asserts ≥ 20 tables |
| E3 | Circular deps / boundary violations | 🟡 Partly fixed | Wallet cycle gone. 3 remain (R2) |
| E4 | Unit tests need live infra | 🟡 Mostly fixed | `security.test.ts` is hermetic now. 1 test is not (R3) |
| E5 | Smoke script blocked by CORS | 🔴 Regressed | Different failure now (R1) |
| E6 | Compose did not migrate | ✅ Fixed | `api` command is `node dist/db/migrate.js && exec node dist/server.js` |
| E7 | `drizzle-kit` audit findings | 🟡 Partly | Still in `devDependencies` (good). `npm audit --omit=dev` still lists 4 moderate issues because `better-auth` pulls `drizzle-kit` in. No CI audit gate (R5) |

---

## 4. Remaining issues and fix plans

Same workflow as before: plan with elephant-goldfish → your approval → implement → unit test → code-review → regression.

### R1 — 🔴 Smoke suite fails at sign-in (regression of E5)

**Evidence:** `npm run test:smoke -- --url http://localhost:4100` →
`Smoke step "signIn" expected HTTP 200, got 403: {"code":"MISSING_OR_NULL_ORIGIN"}`

The fix for E5 removed the `Origin` header from `src/platform/smoke-client.ts` (`buildJsonHeaders` no longer sends it). I reproduced this against the running server:

| Request to `/api/auth/sign-in/email` | Result |
|---|---|
| Node `fetch`, no Origin | 403 `MISSING_OR_NULL_ORIGIN` |
| Node `fetch`, `Origin: http://localhost:3000` (an allowed origin) | 401 (reaches the auth check, as expected) |
| Node `fetch`, `Origin: http://localhost:4100` (the API itself) | 403 `CORS_ORIGIN_NOT_ALLOWED` |
| `curl`, no Origin | 401 (curl sends no browser-style headers, so it hides the problem) |

Node's `fetch` sends browser-style Fetch Metadata headers, so Better Auth demands an Origin. `register` works because it is a custom route, and sign-in is the first Better Auth call.

**Impact:** you cannot verify any deployment (local, staging, production) with the smoke script. A "no Origin" client only works with plain curl.

**Fix plan**
1. Add a `--origin` option and `SMOKE_ORIGIN` env to `scripts/smoke-deploy.ts`.
2. Default it to the first entry of `CORS_ORIGINS` if set, otherwise `http://localhost:3000`. Never default to the API URL.
3. `buildJsonHeaders` sends that origin on every request.
4. In `deploy.yml`, pass `SMOKE_ORIGIN` as the real frontend origin of the target environment.
5. Update `tests/unit/platform/smoke-client.test.ts` (the latest commit shrank it from ~230 lines of changes). Add cases: the header is present, the override works, and sign-in is sent with it.
6. README: document `--origin`.

**Done when:** the smoke suite passes with default env locally, and `deploy.yml` smoke passes against staging.

### R2 — 🟠 Three circular imports and deep cross-module imports remain (E3 partly open)

**Evidence (`madge --circular`):**
1. `branches/limits.ts → subscriptions/limits-enforcer.ts`
2. `subscriptions/limits-enforcer.ts → programs/limits.ts`
3. `subscriptions/limits-enforcer.ts → staff/limits.ts`

Each `limits.ts` imports the real `subscriptionPlanLimitChecker` from the enforcer. The enforcer imports back `import type { ...PlanLimitChecker } from '@/modules/<x>/limits.js'`. Those are type-only, so there is no runtime cycle, but the dependency direction is still circular. The enforcer also imports `branches/repository`, `staff/repository` and `programs/repository` directly instead of going through each module's `index.ts`, which `ARCHITECTURE.md` forbids.

**Impact:** a rule in your own architecture doc is broken, and nothing stops it from growing. CI has no `madge` or boundary lint step.

**Fix plan**
1. Put the three `*PlanLimitChecker` interfaces in a types-only file (e.g. `src/platform/plan-limits.ts`).
2. `branches`, `staff` and `programs` depend on that interface and receive the implementation by injection.
3. The enforcer gets counts through each module's `index.ts` (`countBranches`, `countStaff`, `countPrograms`).
4. Wire everything in one composition root.
5. Add `npx madge --circular --extensions ts --ts-config tsconfig.json src` and an ESLint `no-restricted-imports` rule (deep imports into other modules' internals) to CI.
6. Test: over-limit creation is still rejected for branches, staff and programs.

**Done when:** `madge` reports 0 cycles in CI and all 1122 unit + 142 integration tests pass.

### R3 — 🟠 One unit test still needs a live database (E4 partly open)

**Evidence:** with Postgres stopped, `tests/unit/modules/campaigns/campaigns.worker.test.ts › enforces plan quota upfront in triggerSend and allows after plan upgrade` fails with `ECONNREFUSED 127.0.0.1:5433`.

**Cause:** the test builds `new CampaignsService({...})` without a `db`. The service defaults to the real client (`this.db = deps.db ?? defaultDb`, `service.ts:71`), and `sendCampaign → queueRecipients` then calls `this.db.transaction(...)` against the real database.

**Impact:** `npm run test:unit` fails on a clean machine and in any infra-less CI job, and the "unit tests are hermetic" claim isn't true yet.

**Fix plan**
1. Pass a stub `db` in this test: `{ transaction: async (fn) => fn({}) }`.
2. Search for other `new XService({...})` calls without `db` in `tests/unit`.
3. Prevent regressions: in unit-test setup, point `DATABASE_URL` and `REDIS_URL` at a closed port so any real connection fails loudly. Run the CI unit-test step before the Postgres/Redis services exist, or in a job without them.

**Done when:** `npm run test:unit` passes with Postgres and Redis stopped (1122 / 1122).

### R4 — 🟠 Production migrations can run without the pre-migration safety branch

**Evidence:** `.github/workflows/deploy.yml`, step "Create pre-migration Neon recovery branch" (commit `5b6e52c`): when `NEON_API_KEY` or `NEON_PROJECT_ID` is missing, it now prints a warning and `exit 0`, for **every** environment. The step after it applies migrations to the target database. Compare the migration step right below it, which correctly fails for production when `DATABASE_URL` is missing.

**Impact:** a production release with a missing or expired Neon secret migrates with **no rollback snapshot**, while the README advertises pre-migration snapshots. The skip is only a warning in a long log. Related: `npx neon@latest` is unpinned, so a new CLI release can change behavior in the middle of a deploy.

**Fix plan**
1. Keep the skip for staging only. For `production`, fail with `::error::` when the secrets are missing (same pattern as the migration step).
2. Pin the CLI version (e.g. `npx neon@<x.y.z>`) or use the Neon API action with a fixed version.
3. Make the "Apply migrations" step depend on the snapshot step's success for production.
4. Document the staging-skip behavior in `docs/operations/`.

**Done when:** a dry run with Neon secrets removed fails for production and warns only for staging.

### R5 — 🟡 CI has no guard for the things you just fixed

Current `ci.yml` covers format, lint, typecheck, build, unit, migrate and assert, integration, and Docker build. Missing:

| Missing gate | Why it matters |
|---|---|
| `madge --circular` / boundary lint | R2 can regrow |
| `npm audit --omit=dev --audit-level=high` | E7 has no gate |
| Unit tests in a job without Postgres/Redis | R3 can regrow |
| Smoke run against the built server or compose stack | R1 went unnoticed; the unit test for the client could not see it |
| `npm run lint -- --max-warnings=<n>` | The 7 `any` warnings will grow |

**Fix plan:** add one `quality` job (madge, audit, lint `--max-warnings`), run `test:unit` there with no services, and add a `smoke` job: `docker compose up -d --build`, wait for `/api/v1/health`, run `npm run test:smoke`.

### R6 — 🟡 Docker and Compose changes could not be run here

The Docker daemon is not reachable in my sandbox, so I checked the files by reading them (Node 22 base, multi-stage build, `npm prune --omit=dev`, migrations copied to `dist/db/migrations`, health check, compose `api` migrates then starts) but did not build or run them.

One thing to verify on your machine: `npm ls drizzle-kit --omit=dev` still shows `drizzle-kit` under `better-auth`. After `npm prune --omit=dev` in the builder stage it may or may not remain in the image.

```bash
docker build -t tany-api:check .
docker run --rm tany-api:check node -v          # v22.x
docker run --rm tany-api:check ls node_modules/drizzle-kit   # should NOT exist
docker compose up --build -d && curl -s localhost:4000/api/v1/health
```

### R7 — 🟢 Housekeeping

- 7 ESLint `no-explicit-any` warnings, e.g. `tests/unit/modules/stamps/timezone.test.ts:14`. Replace them with typed stubs.
- `npm audit` (full) reports 4 moderate findings via `drizzle-kit → @esbuild-kit/esm-loader → esbuild`. This is dev-only. Update `drizzle-kit` when a fixed release exists, or record the accepted risk in `docs/decisions/`.

---

## 5. Suggested order

| Order | Item | Effort |
|---|---|---|
| 1 | R1 smoke Origin | 30 min |
| 2 | R4 Neon snapshot guard + pin | 20 min |
| 3 | R3 hermetic campaign test + closed-port guard | 30 min |
| 4 | R2 limit-checker interfaces + boundary lint | 2–3 hrs |
| 5 | R5 CI quality and smoke jobs (needs R1, R2, R3 first) | 45 min |
| 6 | R6 verify Docker on your machine | 10 min |
| 7 | R7 cleanup | 20 min |

## 6. Regression checklist

```bash
npm run format:check && npm run lint && npm run typecheck && npm run build
# stop Postgres + Redis, then:
npm run test:unit                                  # expect 1122 / 1122
# start Postgres + Redis, then:
npm run test:integration                           # expect 142 / 142
node dist/db/migrate.js                            # 29 tables on an empty DB
node dist/server.js &  npm run test:smoke -- --url http://localhost:4100   # all steps OK, default env
npx madge --circular --extensions ts --ts-config tsconfig.json src         # 0 cycles
```
