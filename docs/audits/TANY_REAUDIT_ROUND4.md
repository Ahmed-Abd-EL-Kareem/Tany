# Tany — Re-audit Round 4

Repo: https://github.com/Ahmed-Abd-EL-Kareem/Tany
Compared: `d1e613a` → `95f988c` (latest `main`; 4 commits, 44 files)
Date: 2026-11-28 · Node 22 · Postgres 16 · Redis 7

## 1. Result in one line

Every finding from Round 3 is fixed and verified. **One real problem remains**: `docker compose up` cannot boot the API with its default settings. Everything else left is minor.

## 2. What I re-ran

| Check | Result |
|---|---|
| format:check, typecheck, build | ✅ Pass |
| Lint `--max-warnings=0` | ✅ 0 errors, 0 warnings |
| Unit tests with **Postgres and Redis stopped** | ✅ 124 files / 1157 tests (was 1139) |
| Integration tests (live infra) | ✅ 10 files / 142 tests |
| Fresh DB: `node dist/db/migrate.js` | ✅ 29 tables (migration 0029 added; columns only) |
| Smoke suite, default env and with `--origin` | ✅ Both pass |
| `madge --circular` | ✅ 0 cycles |
| Committed `openapi.json` vs live `/openapi.json` | ✅ 73 paths each, identical except the server URL |
| Docker image build / `docker compose up` | ⛔ Not run: no Docker daemon in my sandbox. I tested the compose config by reproducing its environment in a plain Node process |

## 3. Round 3 findings, verified

| ID | Finding | Status | Evidence |
|---|---|---|---|
| N1 | Cross-module lint rule never fired | ✅ Fixed | Rule is now a `regex` pattern scoped to `src/modules/**`. New `tests/unit/lint/restricted-imports.test.ts` proves a deep import fails and an `index.js` import passes. The 5 old violations are gone (lint is green) |
| N2 | No smoke run in CI | ✅ Fixed | `test` job starts `dist/server.js` on port 4100, waits for `/api/v1/health`, runs `npm run test:smoke` with `SMOKE_ORIGIN`, and always stops the server |
| N3 | Docker unverified | ⛔ Still unverified by me | See Q3 |
| N4 | Migration 0028 had no breakpoints | ✅ Fixed | `--> statement-breakpoint` between all statements |

`quality` CI job now has: `--max-warnings=0`, `madge`, and `npm audit --omit=dev --audit-level=high`.

---

## 4. Remaining issues and fix plans

### Q1 — 🟠 `docker compose up` cannot start the API without a `.env`

**Evidence:** in commit `73f9db4` the `api` service gained
```yaml
environment:
  NODE_ENV: ${NODE_ENV:-production}
  DATABASE_URL: postgres://app:app@postgres:5432/tany
  REDIS_URL: redis://redis:6379
```
Production validation requires `sslmode=require` on `DATABASE_URL` and `rediss://` for Redis. I ran the server with exactly those values, valid secrets and `JOB_RUNNER_BACKEND=postgres`, and it still refuses to start:

```
- DATABASE_URL must be a valid postgres URL with sslmode=require ... in production
- REDIS_URL must use TLS (rediss://) in production
- EMAIL_PROVIDER="console" is not permitted in production
```

Because the compose `environment:` block overrides `.env`, a developer can never fix the first two errors from their `.env` while `NODE_ENV` is production. The only way it works today is if a `.env` copied from `.env.example` sets `NODE_ENV=development`, which compose then picks up for the interpolation. A fresh clone running plain `docker compose up` fails, and the README quick start does not say to copy `.env.example` first.

**Impact:** the first command a new developer runs fails with an environment-validation error.

**Fix plan**
1. In `docker-compose.yml`, change the default to `NODE_ENV: ${NODE_ENV:-development}`. Keep `docker-compose.prod.yml` as the only place with `production`.
2. Give the compose `api` service dev-safe defaults for the other required values (`BETTER_AUTH_SECRET`, `CARD_TOKEN_SECRET`, `JOB_RUNNER_BACKEND=memory`, `EMAIL_PROVIDER=console`, `MESSAGING_PROVIDER=console`), or add a `.env.docker.example`.
3. README quick start: `cp .env.example .env` → `docker compose up --build`.
4. Add a CI step (or the `smoke` job variant) that runs `docker compose up -d --build`, waits for `/api/v1/health`, and runs the smoke suite against port 4000.

**Done when:** on a fresh clone, `docker compose up --build` gives a healthy API and the smoke suite passes against it.

### Q2 — 🟡 The import-boundary rule has narrow coverage

The rule only checks files under `src/modules/**` and only the `@/modules/...` alias. It does not catch:
- relative imports such as `../programs/service.js`;
- deep imports into a module from outside `src/modules` (`src/routes`, `src/jobs`, `src/platform`).

I found no violations of either kind today, so this is about preventing regressions.

**Fix plan:** extend the `no-restricted-imports` patterns with a second regex for relative cross-module paths (`^\.\./(?!index\.js$)[a-z-]+/.+` inside module folders) and apply an equivalent rule to `src/routes`, `src/jobs` and `src/platform`. Add fixture cases to `restricted-imports.test.ts`.

### Q3 — 🟡 Docker image still unverified by me

Please run these once on your machine:

```bash
docker build -t tany-api:check .
docker run --rm tany-api:check node -v                       # v22.x
docker run --rm tany-api:check ls node_modules/drizzle-kit   # should fail: not found
cp .env.example .env && docker compose up --build -d && curl -s localhost:4000/api/v1/health
```

### Q4 — 🟢 Committed `openapi.json` has no generator or drift check

`openapi.json` (about 17,000 lines) was added to the repo root. It matches the live spec today (73 paths; the only difference is `servers[0].url`: `localhost:4000` vs the running port). Nothing generates it, and CI does not compare it, so it will go stale as routes change.

**Fix plan:** add `npm run openapi:export` (writes the spec from `createApp()` with a fixed server URL) and a CI step that exports and runs `git diff --exit-code openapi.json`.

### Q5 — 🟢 Housekeeping

- `docs/` now holds six audit reports (`TANY_*`). Move the closed ones to `docs/audits/` or delete them, and keep a single current one.
- 4 moderate `npm audit` findings via `drizzle-kit → esbuild` remain (dev-only). Record the accepted risk in `docs/decisions/` or update when a fixed release exists.

---

## 5. Suggested order

| Order | Item | Effort |
|---|---|---|
| 1 | Q1 compose default env + README + CI compose smoke | 45 min |
| 2 | Q3 Docker check on your machine | 10 min |
| 3 | Q4 OpenAPI export + CI drift check | 30 min |
| 4 | Q2 broader boundary rules | 30 min |
| 5 | Q5 cleanup | 15 min |

## 6. Regression checklist

```bash
npm run format:check && npm run lint -- --max-warnings=0 && npm run typecheck && npm run build
# stop Postgres + Redis, then:
npm run test:unit                       # expect 1157 / 1157
# start Postgres + Redis, then:
npm run test:integration                # expect 142 / 142
node dist/db/migrate.js                 # 29 tables on an empty DB
node dist/server.js &  npm run test:smoke -- --url http://localhost:4100   # all steps OK
npx madge --circular --extensions ts --ts-config tsconfig.json src         # 0 cycles
cp .env.example .env && docker compose up --build -d && curl -s localhost:4000/api/v1/health   # Q1 proof
```
