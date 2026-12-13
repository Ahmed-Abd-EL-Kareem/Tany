# Tany — Re-audit Round 3

Repo: https://github.com/Ahmed-Abd-EL-Kareem/Tany
Compared: `94ed1ab` → `d1e613a` (latest `main`; 2 commits, 47 files, +2,602 / −275)
Date: 2026-11-28 · Node 22 · Postgres 16 · Redis 7

## 1. Result in one line

All of the previous findings are fixed and verified except two, and the app is healthy. **Two gaps remain**: the new architecture lint rule does not actually fire, and CI still has no smoke or Docker run.

## 2. What I re-ran

| Check | Result |
|---|---|
| `npm ci`, format:check, typecheck, build | ✅ Pass |
| Lint (`--max-warnings=0` in CI) | ✅ 0 errors, 0 warnings (was 7) |
| Unit tests with **Postgres and Redis stopped** | ✅ 121 files / 1139 tests pass (was 1121 / 1122) |
| Integration tests (live infra) | ✅ 10 files / 142 tests pass |
| Fresh DB: `node dist/db/migrate.js` | ✅ 29 tables; new columns from migrations 0027 and 0028 present |
| Server boot from compiled `dist` | ✅ |
| Smoke suite, default env | ✅ All 11 steps OK (health → register → signIn → brand → program → publish → join → lookup → stamp → wallet → analytics) |
| `madge --circular` | ✅ No circular dependency found (was 3) |
| `npm audit --omit=dev --audit-level=high` | ✅ Exit 0 (4 moderate remain, dev-tool only) |
| Docker image build / `docker compose up` | ⛔ Not tested: the Docker daemon is not available in my sandbox |

## 3. Status of the Round 2 findings

| ID | Finding | Status | Evidence |
|---|---|---|---|
| R1 | Smoke sign-in failed (`MISSING_OR_NULL_ORIGIN`) | ✅ Fixed | `--origin` / `SMOKE_ORIGIN` added; smoke passes with default env |
| R2 | 3 circular imports | ✅ Fixed | `src/platform/plan-limits.ts` holds the interfaces; `madge` reports 0; `madge` now runs in CI |
| R3 | Campaign unit test needs a DB | ✅ Fixed | Unit suite passes with infra stopped |
| R4 | Production could skip the Neon recovery branch | ✅ Fixed | Production now fails with `::error::` when secrets are missing; staging only warns; CLI pinned to `neon@9.10.0` |
| R5 | CI had no guards | 🟡 Partly | Added: `--max-warnings=0`, `madge`, `npm audit --audit-level=high`. Still missing: smoke job (N2) |
| R6 | Docker not verifiable here | ⛔ Still unverified by me | See N3 |
| R7 | 7 lint warnings | ✅ Fixed | 0 warnings |

New code in this round also looks sound on a read-through: webhook signature verification (`X-Hub-Signature-256` with raw body, 403 when the verify token is missing), job leases with a poison-pill guard and a heartbeat, campaign send retry columns, and business-timezone handling. Migration 0028 has no `statement-breakpoint` markers between its statements, but it applies cleanly.

---

## 4. Remaining issues and fix plans

Same workflow: plan with elephant-goldfish → your approval → implement → unit test → code-review → regression.

### N1 — 🟠 The new cross-module lint rule does not fire

**Evidence:** `eslint.config.mjs` restricts imports with
`group: ['**/modules/*/(repository|controller|service|routes|schemas)*', '!**/modules/*/(index)*']`.
ESLint `group` patterns are gitignore-style and do not support the `(a|b)` alternation. I proved it with a probe file in `src/modules/branches/` that imports `@/modules/staff/repository.js`: **ESLint reports nothing**.

Real violations already exist and are not caught:

| File | Import |
|---|---|
| `src/modules/admin/impersonation.service.ts` | `@/modules/audit/service.js` |
| `src/modules/admin/subscriptions.routes.ts` | `@/modules/subscriptions/controller.js` |
| `src/modules/admin/plans.routes.ts` | `@/modules/subscriptions/controller.js` |
| `src/modules/public/schemas.ts` | `@/modules/programs/schemas.js` |
| `src/modules/public/schemas.ts` | `@/modules/brand/schemas.js` |

**Impact:** `ARCHITECTURE.md` says modules talk only through `index.ts`, and the README and GATES claim lint enforces it. It does not, so deep imports can grow back unnoticed.

**Fix plan**
1. Replace the `group` patterns with a `regex` pattern. I tested this version and it flags the probe import while allowing `index.js`:
   ```js
   'no-restricted-imports': ['error', { patterns: [{
     regex: '^@/modules/[^/]+/(?!index\\.js$).+',
     message: 'Cross-module internal imports are forbidden by ARCHITECTURE.md. Import only from the module root/index.ts.',
   }]}]
   ```
2. This regex also flags a module importing its own files through the `@/modules/<self>/...` alias. Either switch those to relative imports or use `eslint-plugin-boundaries`, which understands "same module" natively.
3. Fix the 5 violations above by exporting what is needed from each module's `index.ts` (`auditService`, the subscriptions handlers, the programs and brand schemas).
4. Add a unit or lint test: a fixture file with a deep import must fail lint.

**Done when:** the probe file fails lint, the 5 violations are fixed, and CI lint is green.

### N2 — 🟡 CI still has no smoke run

**Evidence:** `.github/workflows/ci.yml` has jobs `test` and `docker-build` only. Nothing runs `npm run test:smoke`. The sign-in break in the last round went unnoticed for this reason, and only a unit test with a mocked fetch covers the client.

**Fix plan:** add a `smoke` job after `test`. It should start the built server (`node dist/server.js` with the CI Postgres and Redis services and `PORT=4100`), wait for `/api/v1/health`, then run `npm run test:smoke -- --url http://localhost:4100 --origin http://localhost:3000`. Optionally add a second step that runs the same against `docker compose up -d --build`.

**Done when:** a change that breaks register → stamp → wallet turns CI red.

### N3 — 🟡 Docker files verified by reading only

I couldn't build or run Docker here. Please run once on your machine:

```bash
docker build -t tany-api:check .
docker run --rm tany-api:check node -v                      # v22.x
docker run --rm tany-api:check ls node_modules/drizzle-kit   # should fail: not found
docker compose up --build -d && curl -s localhost:4000/api/v1/health   # status "ok"
```

`drizzle-kit` is still installed under `better-auth` in the production dependency tree, so check that `npm prune --omit=dev` removes it from the image. If it stays, it adds weight but no runtime risk.

### N4 — 🟢 Housekeeping

- Migration 0028 uses several statements without `--> statement-breakpoint`, unlike 0027. It works today, but Drizzle's convention is one statement per breakpoint, which makes partial failures easier to diagnose.
- 4 moderate audit findings through `drizzle-kit → esbuild` remain (dev-only). Record the accepted risk in `docs/decisions/` or update when a fixed release exists.

---

## 5. Suggested order

| Order | Item | Effort |
|---|---|---|
| 1 | N1 regex lint rule + fix the 5 imports | 45 min |
| 2 | N2 CI smoke job | 30 min |
| 3 | N3 Docker check on your machine | 10 min |
| 4 | N4 housekeeping | 15 min |

## 6. Regression checklist

```bash
npm run format:check && npm run lint -- --max-warnings=0 && npm run typecheck && npm run build
# stop Postgres + Redis, then:
npm run test:unit                       # expect 1139 / 1139
# start Postgres + Redis, then:
npm run test:integration                # expect 142 / 142
node dist/db/migrate.js                 # 29 tables on an empty DB
node dist/server.js &  npm run test:smoke -- --url http://localhost:4100   # all 11 steps OK
npx madge --circular --extensions ts --ts-config tsconfig.json src         # 0 cycles
# N1 proof: a probe file importing '@/modules/staff/repository.js' must fail lint
```
