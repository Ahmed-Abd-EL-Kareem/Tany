# Phase 0 - Foundation and tooling

**Status:** [ ] not started | **Depends on:** nothing | **Modules touched:** platform, config, db, middleware

**Goal:** a running, tested, documented empty API with the Docker dev environment, ready for every later phase.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### 0.1 Repo init
- Git repo (`tany-api`), `package.json` (name `tany-api`), TypeScript `strict`, path aliases, ESLint + Prettier, conventional commits, `.gitignore`, README skeleton.
- Add `.agents/` folder (rules, skills, workflows) per `ANTIGRAVITY_SETUP.md`.
- Add architecture lint rule skeleton (`no-restricted-imports` or dependency-cruiser) from `ARCHITECTURE.md` section 5.
- Unit tests: a trivial smoke test proving the test runner and TS config work.

### 0.2 Docker
- `Dockerfile` (multi-stage, non-root), `docker-compose.yml` (compose project name `tany`; services api, postgres, redis, adminer; database name `tany`), test profile, `.dockerignore`, `.env.example`.
- Unit tests: none (infrastructure). Verified by Phase 0 integration suite.

### 0.3 Config and logging
- Zod-validated env loader (app exits on invalid config), pino logger, request-id.
- Unit tests: env schema accepts valid input, rejects missing/invalid values, applies defaults.

### 0.4 Express app skeleton
- `app.ts`/`server.ts` split, helmet, cors, JSON parsing, standard error handler (`AppError`), 404 handler.
- Unit tests: error handler formats `{ error: { code, message, details } }`; hides stack in production; maps `AppError` status codes.

### 0.5 Database layer
- Drizzle client, drizzle-kit config, first migration, `db:migrate`, `db:generate` scripts.
- Unit tests: client factory reads config; migration scripts are invokable (integration verifies run).

### 0.6 Redis client
- Single `ioredis` client module using `REDIS_URL`, graceful shutdown, health ping helper.
- Unit tests: client creation with mocked ioredis, health helper returns ok/fail.

### 0.7 OpenAPI/Swagger
- zod-to-openapi registry in `platform/openapi.ts`, spec assembly at startup, `/docs` (Swagger UI) and `/openapi.json`.
- Unit tests: registering a sample route produces expected spec entry; spec builds without errors.

### 0.8 Test harness
- Vitest config, Supertest helper, test database creation/migration/teardown, factories, `npm test` and `npm run test:integration`.
- Unit tests: helper utilities (id factory, clock) behave deterministically.

### 0.9 CI
- GitHub Actions: install, lint, typecheck, unit, start Postgres/Redis services, integration.
- Unit tests: none; pipeline must be green on a PR.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /api/v1/health | none | Liveness + DB + Redis status |
| GET | /docs | none (dev) | Swagger UI |
| GET | /openapi.json | none (dev) | Raw OpenAPI spec |

## Integration test suite (phase gate)
- `docker compose up` brings up api + postgres + redis healthy.
- Migrations run clean on an empty database.
- `GET /health` reports db and redis ok; reports degraded if one is stopped.
- Unknown route returns the standard 404 body; malformed JSON returns standard 400.
- `/openapi.json` is valid OpenAPI and contains `/health`.
- App refuses to start with a missing required env var.

## Docs to update
OpenAPI (health), README (setup from clean clone), `.env.example`.

## Exit criteria
All 0.x steps closed, integration suite green in CI, phase report sent (summary + routes above), owner approval to start Phase 1.
