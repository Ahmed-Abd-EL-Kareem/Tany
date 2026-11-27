# Tany — Repo Audit & Fix Plan

Repo: https://github.com/Ahmed-Abd-EL-Kareem/Tany
Audit date: 2026-11-27 · Node 22 · Postgres 16 · Redis 7 (local)

## 1. Verification summary

| Check | Result |
|---|---|
| `npm ci`, format:check, lint, typecheck, build | ✅ Pass |
| Server boot (`node dist/server.js`) | ✅ health 200 (db + redis ok), `/docs`, `/openapi.json` (72 paths), standard 404 body |
| Migrations (`NODE_ENV=development`) | ✅ 25 migrations → 29 tables |
| Unit tests | ✅ 114 files / 1083 tests (needs live Postgres + Redis, see E4) |
| Integration tests | ✅ 142 tests |
| Smoke suite (`CORS_ORIGINS` includes target URL) | ✅ register → signIn → brand → program → publish → join → lookup → stamp → wallet link → analytics |

**Verdict:** the app works. Below are the 7 issues found. None break local behavior, but E1 and E2 will bite in Docker/CI.

## 2. Issues at a glance

| ID | Severity | Issue | Area |
|---|---|---|---|
| E1 | 🔴 High | Dockerfile uses Node 20; `google-auth-library@11` (+ `gaxios`, `gcp-metadata`) require Node ≥ 22 | Docker / Wallet |
| E2 | 🔴 High | CI `db:migrate` step is a silent no-op (`NODE_ENV=test` guard in `migrate.ts`) | CI / DB |
| E3 | 🟠 Medium | 4 circular dependencies + cross-module deep imports (violates ARCHITECTURE.md) | Architecture |
| E4 | 🟠 Medium | Unit tests depend on live Postgres/Redis (2 tests hit real `/health`) | Tests |
| E5 | 🟡 Low | Smoke script gets `403 CORS_ORIGIN_NOT_ALLOWED` unless `CORS_ORIGINS` includes target URL | Scripts |
| E6 | 🟡 Low | `docker compose up` does not run migrations → empty DB | Docker |
| E7 | 🟡 Low | `npm audit --omit=dev`: 4 moderate, all via `drizzle-kit` (dev tool) | Dependencies |

---

## 3. Details and fix plans

Each fix follows PROJECT_RULES: plan with elephant-goldfish → wait for approval → implement (typescript-lsp + code-simplifier) → unit test → code-review → OpenAPI check → regression.

### E1 — Dockerfile Node 20 vs dependencies requiring Node 22

**Evidence:** `Dockerfile` line 1 `FROM node:20-alpine`. `google-auth-library ^11.3.4` (prod dep, used in `src/modules/wallet/clients/google-wallet.client.ts`) and `gaxios`, `gcp-metadata` declare `engines.node >= 22`. CI already uses Node 22. `package.json` has no `engines` field.

**Impact:** Wallet code can fail or behave unpredictably in the production image; local/CI pass because they use Node 22.

**Fix plan**
1. Change all stages in `Dockerfile` to `node:22-alpine`.
2. Add `"engines": { "node": ">=22.12" }` to `package.json`; add `.nvmrc` with `22`.
3. Set `engine-strict=true` in `.npmrc` so the wrong Node fails at install.
4. Verify: `docker build .`, run the container, run `npm run test:smoke -- --url http://localhost:<port>`, and call a wallet-link endpoint.

**Done when:** image builds on Node 22, `docker run ... node -v` prints v22, smoke passes against the container.

### E2 — CI migration step does nothing

**Evidence:** `.github/workflows/ci.yml` sets `NODE_ENV=test` globally. `src/db/migrate.ts` runs its CLI only when `NODE_ENV !== 'test'`, so `npm run db:migrate` exits 0 with 0 tables created (verified: 0 tables with `NODE_ENV=test`, 25 migrations with `NODE_ENV=development`). Integration tests pass only because `tests/helpers/db.ts` migrates by itself.

**Impact:** CI never validates the real CLI migration path used by `start:migrate` and deploys.

**Fix plan**
1. In `src/db/migrate.ts`, replace the env guard with an entry-point check (`import.meta.url` vs `process.argv[1]`), so importing `runMigrations` in tests never auto-runs, and running the file always does.
2. Add a unit test: importing the module does not trigger migration; `runMigrations` is exported and callable.
3. In CI, add a step after `db:migrate` that asserts tables exist (`psql -c "select count(*) from information_schema.tables where table_schema='public'"` > 20).
4. Run `npm run start:migrate` once in the docker-build job against the service Postgres.

**Done when:** the CI migrate step creates 29 tables and the assertion passes; breaking a migration file makes CI fail.

### E3 — Circular dependencies and module-boundary violations

**Evidence (`madge --circular`):**
1. `branches/limits.ts → subscriptions/limits-enforcer.ts`
2. `subscriptions/limits-enforcer.ts → programs/limits.ts`
3. `subscriptions/limits-enforcer.ts → staff/limits.ts`
4. `wallet/index.ts → wallet/controller.ts → wallet/service.ts`

Also `limits-enforcer.ts` imports `branches/repository`, `staff/repository`, `programs/repository` directly (bypassing module `index.ts`), and several modules import other modules' internals (`admin → subscriptions/controller.js`, `public → programs/schemas.js`, `auth → brand/tokens.js`).

**Impact:** fragile import order, harder testing, breaks the "modules talk only through public API" rule.

**Fix plan**
1. Create `src/platform/plan-limits.ts` (or `subscriptions/limit-contract.ts`) containing only the `PlanLimitChecker` interfaces (types, no runtime imports).
2. `branches`, `staff`, `programs` depend on that interface only; they receive the checker by injection.
3. `subscriptions/limits-enforcer.ts` stays the implementation; it reads counts via each module's `index.ts` exports (`countBranches()`, `countStaff()`, `countPrograms()`), not their repositories.
4. Wire everything in one composition file (`src/app-wiring.ts`) called from `app.ts`/`server.ts`.
5. Wallet: stop `index.ts` re-exporting things that `controller`/`service` import back; move shared types to `wallet/types.ts`.
6. Re-export what other modules need (`brand` tokens, `programs` schemas, subscriptions controller handlers) from each module's `index.ts` and update imports.
7. Add ESLint `no-restricted-imports` (or `eslint-plugin-boundaries`) and `madge --circular` to CI so it cannot regress.
8. Tests: existing unit/integration suites must stay green; add a test that plan limits still reject over-limit branch/staff/program creation.

**Done when:** `madge --circular` reports 0, lint blocks deep cross-module imports, all 1083 + 142 tests pass.

### E4 — Unit tests require live infrastructure

**Evidence:** `tests/unit/platform/security.test.ts` calls the real `GET /api/v1/health`; without Postgres/Redis it returns 503 and 2 tests fail. `handleHealthCheck` already accepts injectable `dbChecker` / `redisChecker`.

**Impact:** `npm test` fails on a clean machine; unit tests are not truly unit tests.

**Fix plan**
1. In `security.test.ts`, mock `checkDbHealth` / `checkRedisHealth` (`vi.mock`) or build a tiny app with `createCorsOptions` and a stub `/ping` route.
2. Keep real-infra checks only in `tests/integration/*`.
3. Add `test:unit` (no infra) and `test:integration` (needs Docker) scripts; CI runs unit first with no services to prove independence.

**Done when:** `npm run test:unit` passes with Postgres and Redis stopped.

### E5 — Smoke script blocked by CORS

**Evidence:** `src/platform/smoke-client.ts` sends `origin: baseUrl`; `createCorsOptions` rejects origins not in `CORS_ORIGINS` (default `http://localhost:3000`) → 403 on register.

**Fix plan** (pick one)
- **A (preferred):** drop the `Origin` header from the smoke client; non-browser requests without Origin are already allowed.
- **B:** keep it and document `CORS_ORIGINS=<target url>` in the README and `scripts/smoke-deploy.ts --help`.
- Add a unit test for the smoke client headers.

**Done when:** `npm run test:smoke -- --url http://localhost:4100` passes with default env.

### E6 — Docker Compose doesn't migrate

**Evidence:** `docker-compose.yml` `api` service runs `node dist/server.js`; no migration step.

**Fix plan**
1. Set the `api` command to `npm run start:migrate` (dev compose only), or add a one-shot `migrate` service (`depends_on: postgres: condition: service_healthy`) and make `api` depend on it with `service_completed_successfully`.
2. Make sure `DATABASE_URL_UNPOOLED` falls back to `DATABASE_URL` (already does).
3. Update README quick-start: `docker compose up` → ready with tables.
4. Production keeps the existing pre-deploy migration step in `deploy.yml`.

**Done when:** `docker compose up --build` on a clean volume gives a working API (`/health` 200, register works).

### E7 — Moderate vulnerabilities via drizzle-kit

**Evidence:** `npm audit --omit=dev` shows 4 moderate issues, all through `node_modules/drizzle-kit`.

**Fix plan**
1. Confirm `drizzle-kit` is in `devDependencies` (move it if it is under `dependencies`).
2. Confirm the Docker runner stage uses `npm ci --omit=dev` so it is not shipped.
3. Update `drizzle-kit` to the latest patched version; if no fix exists, document the accepted risk in `docs/decisions/`.
4. Add `npm audit --omit=dev --audit-level=high` to CI.

**Done when:** the production image contains no `drizzle-kit`; the CI audit step passes.

---

## 4. Suggested order

| Order | Item | Effort | Why this order |
|---|---|---|---|
| 1 | E1 Node 22 in Docker | 15 min | Prevents a production failure |
| 2 | E2 migrate guard + CI assertion | 30 min | CI currently gives false confidence |
| 3 | E6 compose migration | 20 min | Fresh-clone developer experience |
| 4 | E4 unit tests without infra | 45 min | Reliable `npm test` |
| 5 | E5 smoke CORS | 15 min | Deploy-verification script works first time |
| 6 | E7 audit hygiene | 15 min | Quick cleanup |
| 7 | E3 boundary refactor | 3–4 hrs | Largest change; do as its own PR with the lint/madge guard |

Branch plan: one PR for E1+E2+E5+E6+E7 (infra/config), one for E4 (tests), one for E3 (architecture).

## 5. Regression checklist (run after each PR)

```bash
npm run format:check && npm run lint && npm run typecheck && npm run build
npm run test:unit            # must pass with no Postgres/Redis (after E4)
docker compose up -d postgres redis
npm run test:integration
NODE_ENV=development npm run db:migrate     # 25 migrations / 29 tables
npm run test:smoke -- --url http://localhost:4100
docker build . && docker run --rm <image> node -v   # v22.x
npx madge --circular --extensions ts src             # 0 cycles (after E3)
```
