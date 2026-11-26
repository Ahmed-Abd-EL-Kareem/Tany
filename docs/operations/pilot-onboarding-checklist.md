# Pilot Onboarding Checklist

Pre-launch operational checklist before onboarding the first pilot coffee shops and salons onto **Tany**.

## 1. Infrastructure & Deployment Readiness
- [ ] **CI/CD green:** `.github/workflows/ci.yml` (`lint`, `typecheck`, `format:check`, `build`, OpenAPI init check, `unit` + `integration` tests, `docker-build`) passes on release commit.
- [ ] **Neon PostgreSQL (`production`):** Branch (`production`) online, migrations (`0000`–`0024`) applied, `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` configured in host secrets, point-in-time recovery window verified.
- [ ] **Upstash Redis:** TLS URL (`rediss://...`) configured, free-tier daily command budget headroom verified (`< 10k` cmds/day via Postgres-backed job runner for non-scheduled jobs).
- [ ] **QStash / Job Runner:** `JOB_RUNNER_BACKEND` set (`postgres` for MVP without QStash, or `qstash` with verified `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`).
- [ ] **Health Check:** `GET /api/v1/health` returns `200 OK` with `database.status = "ok"` and `redis.status = "ok"`.
- [ ] **Smoke Test Passed:** `npm run test:smoke -- --url <PUBLIC_URL> --check-docs-disabled` passes cleanly and synthetic smoke business is cleaned up afterward.

## 2. Security, Privacy & PDPL Compliance
- [ ] **Secrets Hygiene:** Production `BETTER_AUTH_SECRET`, `PII_ENCRYPTION_KEY` (64-hex), `QR_SIGNING_SECRET`, and `TRUST_PROXY` set cleanly; zero `.env*` secrets committed in git.
- [ ] **OpenAPI Gated:** `ENABLE_API_DOCS` is unset/`false` in production; `GET /docs` and `GET /openapi.json` return `404`.
- [ ] **CORS & Origin Enforcement:** `CORS_ORIGINS`, `APP_BASE_URL`, `API_BASE_URL`, and `BETTER_AUTH_URL` match exact HTTPS frontend/API domains; wildcard CORS blocked.
- [ ] **PDPL Controls Active:** Public join records `privacyPolicyVersion` and `consentTextVersion`; customer consent withdrawal (`PATCH /api/v1/public/cards/:publicId/consent`) and erasure (`POST /api/v1/customers/:id/erase`) routes tested; retention purge job configured.
- [ ] **Sentry PII Scrubbing:** `SENTRY_DSN` configured (when active) with `sendDefaultPii: false` and phone/email/token scrubbing enabled.

## 3. Pilot Shop Provisioning (Per Shop)
- [ ] **Business & Owner Account:** Owner registers via `POST /api/v1/auth/register-business` (or admin provisioning), verifies branch name/address in `PATCH /api/v1/branches/:id`.
- [ ] **Brand Identity:** Shop logo, colors (`primaryColor`, `backgroundColor`, `textColor`), radius, and Arabic-friendly font (`cairo` / `alexandria` / `tajawal`) saved via `PUT /api/v1/brand`.
- [ ] **Loyalty Program:** First program created (`stampsRequired`, Arabic + English `rewardText`) and published (`POST /api/v1/programs/:id/publish`).
- [ ] **Staff Accounts:** Cashier/manager accounts invited with least-privilege roles (`employee` for POS stamping/redemption, `manager` for branch oversight).
- [ ] **Google Wallet (Optional / Live Creds):** Verify `GOOGLE_WALLET_ISSUER_ID` and `GOOGLE_WALLET_SERVICE_ACCOUNT_KEY` if live Android Wallet passes are enabled for the pilot; verify fallback/save link behavior on a test Android phone.
- [ ] **Printed QR Standee:** Generate/test shop join link (`/join/:programSlug`) with a real phone (`010...` / `011...` / `012...` / `015...`) and confirm SMS/OTP or direct join flow works end-to-end.

## 4. POS Dry Run & Monitoring
- [ ] **Cashier Dry Run:** Cashier signs in, scans test card QR or searches phone (`GET /api/v1/cards/lookup`), issues 1 test stamp (`POST /api/v1/stamps`), and verifies idempotency on double-tap (`Idempotency-Key`).
- [ ] **Analytics Check:** Owner opens `GET /api/v1/analytics/overview?period=30d` and confirms the test visit and stamp appear immediately.
- [ ] **Uptime & Alerts:** `.github/workflows/uptime-monitor.yml` active (5-minute `/api/v1/health` probe) and alert channel tested.
- [ ] **Rollback Drill Known:** On-call engineer has access to [Deploy and Rollback Runbook](deploy-and-rollback-runbook.md) and Neon branch recovery steps.
