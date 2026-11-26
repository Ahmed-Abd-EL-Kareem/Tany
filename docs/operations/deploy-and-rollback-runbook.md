# Deployment, Secrets & Rollback Runbook (Phase 10.4)

This runbook documents the CI/CD pipeline, secret placement rules, database migration safety, and rollback procedures for **Tany API**.

---

## 1. Pipeline Overview

- **CI ([.github/workflows/ci.yml](../../.github/workflows/ci.yml))**: Runs on every push and pull request to `main` / `master`:
  1. `format:check` -> `lint` -> `typecheck` -> `build` (`dist/server.js`) -> OpenAPI initialization check
  2. `test:unit` (Vitest)
  3. `db:migrate` + `test:integration` against ephemeral Postgres 16 + Redis 7 services
  4. `docker-build` validation using [Dockerfile](../../Dockerfile)
- **CD ([.github/workflows/deploy.yml](../../.github/workflows/deploy.yml))**:
  - Push to `main` / `master` -> **staging** (`Render` deploy hook)
  - Tag `v*.*.*` (e.g. `v1.0.0`) -> **production** (Oracle Cloud VM via Docker Compose)
  - Manual `workflow_dispatch` -> supports `environment` (`staging` | `production`) and `dry_run` (`true` | `false`).

---

## 2. Secrets Architecture (Zero Secrets in Git)

All credentials live **only** in:
1. **GitHub Repository -> Settings -> Environments** (`staging` and `production`)
2. **Host Runtime Secret Store** (Render Env Vars for staging; `/opt/tany-api/.env.production.local` on Oracle Cloud VM)

### Required GitHub Environment Secrets

| Secret | Used By | Purpose |
|---|---|---|
| `DATABASE_URL` | Runtime / `migrate` | Neon pooled URL (`-pooler.../?sslmode=require`) |
| `DATABASE_URL_UNPOOLED` | `migrate` | Neon direct URL for Drizzle DDL migrations |
| `REDIS_URL` | Runtime | Upstash TLS URL (`rediss://...`) |
| `BETTER_AUTH_SECRET` | Runtime | Session signing key (>= 32 random chars) |
| `CARD_TOKEN_SECRET` | Runtime | Card token HMAC secret (>= 32 random chars) |
| `SUPERADMIN_PASSWORD` | Runtime | Initial superadmin seed password |
| `NEON_API_KEY` *(optional)* | `migrate` | Allows CI to create pre-deploy Neon recovery branches |
| `NEON_PROJECT_ID` *(optional)* | `migrate` | Neon project ID (`plain-poetry-49736078`) |
| `RENDER_STAGING_DEPLOY_HOOK` | `deploy` (staging) | Render deploy webhook URL |
| `STAGING_HEALTH_URL` | `deploy` (staging) | `https://<staging-host>/api/v1/health` |
| `PROD_HOST`, `PROD_USER`, `PROD_SSH_KEY`, `PROD_APP_DIR` | `deploy` (production) | SSH credentials for Oracle Cloud VM |

---

## 3. Migration & Rollback Plan

### Pre-Migration Safety
1. Always ship **backward-compatible (expand/contract)** Drizzle migrations before removing columns/tables used by the previous container image.
2. When `NEON_API_KEY` and `NEON_PROJECT_ID` are set, `deploy.yml` creates a timestamped Neon branch `pre-deploy-<tag>-<sha>` before running `node dist/db/migrate.js`.

### Rollback Procedure

#### Scenario A: Application Bug (No Breaking Schema Change)
- **Automated:** On production SSH deploy, if `GET /api/v1/health` fails after startup, `deploy.yml` automatically restores the previous `API_IMAGE` tag and restarts the container.
- **Manual (Oracle Cloud VM):**
  ```bash
  cd /opt/tany-api
  API_IMAGE="ghcr.io/<owner>/tany:<previous-good-tag>" docker compose -f docker-compose.prod.yml up -d api
  curl -fsS http://127.0.0.1:4000/api/v1/health
  ```
- **Manual (Render Staging):** Click **Rollback** on the previous healthy deploy in the Render dashboard.

#### Scenario B: Bad Migration or Data Corruption
1. **Pause traffic / stop API container** (`docker compose -f docker-compose.prod.yml stop api`).
2. **Restore Neon database** to the `pre-deploy-<tag>-<sha>` branch or use Neon Point-in-Time Recovery (PITR) per [backup-restore-drill.md](backup-restore-drill.md).
3. **Redeploy previous known-good image tag** and verify `GET /api/v1/health` returns `200` (`database: "ok"`, `redis: "ok"`).
