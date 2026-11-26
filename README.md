# Tany API (`tany-api`)

Backend REST API for **Tany (تاني)** — Digital loyalty stamp cards for Egyptian local businesses saved directly to customer phone wallets.

## Architecture

Tany is built as a **Modular Monolith** in Node.js and TypeScript.
Key documentation:

- [PROJECT_RULES.md](docs/PROJECT_RULES.md): Non-negotiable development rules and the 9-gate step workflow.
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): System layout, module boundaries, layers, and event bus rules.
- [PROJECT_PLAN.md](docs/PROJECT_PLAN.md): Technical stack, data model, and environment setup.
- [PROJECT_PHASES.md](docs/PROJECT_PHASES.md): Full roadmap from Phase 0 to Phase 10.

## Development Scripts

- `npm run build`: Compile TypeScript into `dist/`.
- `npm run typecheck`: Type check without emitting files (`tsc --noEmit`).
- `npm run lint`: Run ESLint checks across the codebase.
- `npm run format`: Format files with Prettier.
- `npm run test:unit`: Run all unit tests with Vitest.
- `npm run test:integration`: Run all integration test suites against local test database.

## Environment Configuration

Copy `.env.example` to `.env` and configure required variables:

- **Databases**: `DATABASE_URL` (PostgreSQL 16), `REDIS_URL` (Redis 7)
- **Auth**: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
- **Cloudinary (Phase 2 Branding & Uploads)**:
  - `CLOUDINARY_CLOUD_NAME`: Cloudinary account cloud name
  - `CLOUDINARY_API_KEY`: Cloudinary API key
  - `CLOUDINARY_API_SECRET`: Cloudinary API secret key
- **Google Wallet (Phase 5)**:
  - `GOOGLE_WALLET_ISSUER_ID`: Google Pay & Wallet Console Issuer ID (e.g. `3388000000023247971`)
  - `GOOGLE_WALLET_SA_EMAIL`: GCP Service Account email with Wallet API enabled
  - `GOOGLE_WALLET_PRIVATE_KEY`: RSA private key for the service account (in PEM format)
  - `GOOGLE_WALLET_CLASS_PREFIX`: Class prefix identifier (e.g. `tany_dev`)
  - `GOOGLE_WALLET_CALLBACK_SECRET`: Optional HMAC shared secret for webhook callback verification
- **Email & Messaging**: `RESEND_API_KEY`, `EMAIL_FROM`, `MESSAGING_PROVIDER`

## Google Wallet Setup Guide (Phase 5)

1. **Google Cloud Console**:
   - Create a Google Cloud Project (e.g. `casheye-496417`).
   - Enable the **Google Wallet API** (`walletobjects.googleapis.com`).
   - Create a Service Account (e.g. `tany-wallet-eg@...`) and create an RSA JSON private key.
2. **Google Pay & Wallet Console**:
   - Register an Issuer Account and note the **Issuer ID** (`GOOGLE_WALLET_ISSUER_ID`).
   - Under **Users / API Access**, invite the Service Account email with Developer or Admin access.
   - Newly created issuer accounts operate in **Demo Mode** until Google approves production publishing. In demo mode, only whitelisted test Google accounts can save the passes.
3. **Pass Architecture**:
   - Each loyalty program generates a unique Google Wallet Class (`${issuerId}.${classPrefix}_${programId}`).
   - Each customer card generates a Google Wallet Object (`${issuerId}.${classPrefix}_${cardId}`).
   - Stamping, redemption, and void operations enqueue background updates (`WalletQueue`) with exponential backoff and retry limits, completely decoupled from Postgres stamping transactions.
   - If Google Wallet APIs are offline or unreachable, stamping and web cards function with 100% availability.

## Analytics & Reporting (Phase 6)

The Analytics module provides retention, loyalty engagement, and operational performance insights for business owners and store managers.

### Metric Definitions

- **Total Customers**: Count of active customers holding loyalty cards under the business up to the end of the query period. When filtered by branch, counts distinct customers who transacted at that branch.
- **New Customers**: Count of customers whose first card / registration was created within the selected period window.
- **Visits**: Total customer engagement events (`stamp` or `redeem` transactions) during the window.
- **Net Stamps**: Total stamps issued minus stamps voided (`stampsIssued - stampsVoided`) within the period.
- **Redemptions**: Total reward redemptions completed within the period.
- **Period Comparison**: Every overview KPI returns `current`, `previous` (an identically-sized preceding period window), and `changePercentage` (with `null` on zero baseline).
- **Inactive Customers**: Win-back list targeting customers with no visits for `inactiveDays` (default: 30 days) or within `stampsToReward` of earning their next reward.
- **Staff Performance & Anomalies**: Aggregates stamps, voids, and redemptions per staff member with automated anomaly detection for rapid stamping (>10 stamps in 5 minutes) or high void rates (>10% with at least 5 voids).
- **Reward Statistics & Liability**: Tracks rewards issued, redeemed, and outstanding liability (unredeemed rewards currently held by customers), along with average visits required to earn a reward.
- **Branch Comparison & Caching**: Owner-only comparison of visits, net stamps, redemptions, and active customers across branches. Cached in Redis with a 60-second TTL and automatically invalidated upon any `card.stamped`, `card.redeemed`, or `stamp.voided` event.

### Available Analytics Endpoints

| Method | Path                                   | Auth Role          | Description                                      |
| ------ | -------------------------------------- | ------------------ | ------------------------------------------------ |
| `GET`  | `/api/v1/analytics/overview`           | `owner`, `manager` | Aggregate KPIs with period comparison            |
| `GET`  | `/api/v1/analytics/visits`             | `owner`, `manager` | Time-series visit & stamp buckets (day/week)     |
| `GET`  | `/api/v1/analytics/inactive-customers` | `owner`, `manager` | Win-back customer list with days inactive        |
| `GET`  | `/api/v1/analytics/staff`              | `owner`, `manager` | Per-staff performance and anomaly flags          |
| `GET`  | `/api/v1/analytics/rewards`            | `owner`, `manager` | Reward issuance, redemption, and liability stats |
| `GET`  | `/api/v1/analytics/branches`           | `owner`            | Cross-branch performance comparison (cached)     |

## Super Admin & Subscriptions (Phase 7)

Phase 7 implements SaaS operations, subscription lifecycles, tier-based limit enforcement, business suspensions, platform KPIs, and audited superadmin impersonation.

### Manual Billing Procedure (InstaPay & Bank Transfer)

In the Egyptian market, B2B SaaS subscriptions often rely on offline bank transfers, InstaPay transfers, or cash receipts rather than automated recurring credit card debits.

1. **Merchant Request**:
   - The business owner reviews available plans via `GET /api/v1/plans` and selects a tier (`basic`, `pro`, `enterprise`).
   - The merchant transfers payment via **InstaPay** (to the platform's handle/phone number) or **Direct Bank Transfer** (to the corporate bank account).
   - The merchant communicates proof of payment (reference number / screenshot) to Tany operations.
2. **Superadmin Verification & Activation**:
   - The superadmin logs in and navigates to the admin console.
   - The superadmin calls `POST /api/v1/admin/businesses/:id/subscription` with:
     ```json
     {
       "planId": "<plan-uuid>",
       "paymentMethod": "instapay",
       "paymentReference": "IPN-2026-94821",
       "billingCycle": "monthly",
       "startsAt": "2026-11-21T00:00:00.000Z",
       "notes": "Verified payment via CIB InstaPay transaction #94821"
     }
     ```
   - The subscription transitions immediately to `active`, computing `currentPeriodEnd` based on the billing cycle.
3. **Automated Expiry & Grace Period**:
   - When `currentPeriodEnd` lapses, the subscription transitions to `grace` period (e.g., 3 days).
   - If unrenewed after grace, it transitions to `expired`.
   - Once expired, stamping transactions and public customer joins are blocked (`403 BUSINESS_SUSPENDED`), while read access to historical analytics remains available.
4. **Suspension & Reactivation**:
   - Superadmin can manually suspend a shop via `PATCH /api/v1/admin/businesses/:id` (`status: "suspended"`), revoking all active user sessions immediately and blocking login.
   - Reactivation (`status: "active"`) restores access instantly.

### Available Admin Endpoints

| Method   | Path                                        | Auth Role          | Description                                       |
| -------- | ------------------------------------------- | ------------------ | ------------------------------------------------- |
| `GET`    | `/api/v1/plans`                             | `owner`, `manager` | List public subscription plans and feature limits |
| `GET`    | `/api/v1/subscription`                      | `owner`            | View business current subscription and usage      |
| `GET`    | `/api/v1/admin/plans`                       | `superadmin`       | List all platform plans                           |
| `POST`   | `/api/v1/admin/plans`                       | `superadmin`       | Create new plan with tier limits                  |
| `PATCH`  | `/api/v1/admin/plans/:id`                   | `superadmin`       | Update plan pricing or limits                     |
| `DELETE` | `/api/v1/admin/plans/:id`                   | `superadmin`       | Delete unreferenced plan                          |
| `GET`    | `/api/v1/admin/businesses`                  | `superadmin`       | Search and filter platform businesses             |
| `GET`    | `/api/v1/admin/businesses/:id`              | `superadmin`       | Full business details with plan and branches      |
| `PATCH`  | `/api/v1/admin/businesses/:id`              | `superadmin`       | Suspend or reactivate business                    |
| `POST`   | `/api/v1/admin/businesses/:id/subscription` | `superadmin`       | Manually activate or extend subscription          |
| `GET`    | `/api/v1/admin/businesses/:id/audit-logs`   | `superadmin`       | Business-scoped audit trail                       |
| `GET`    | `/api/v1/admin/audit-logs`                  | `superadmin`       | Platform-wide audit trail                         |
| `GET`    | `/api/v1/admin/stats/overview`              | `superadmin`       | Platform KPIs (shops, active subs, stamps)        |
| `POST`   | `/api/v1/admin/impersonate/:userId`         | `superadmin`       | Start audited support impersonation session       |
| `POST`   | `/api/v1/admin/impersonate/stop`            | Authenticated      | Terminate active impersonation session            |

## Messaging, Consent & Campaigns (Phase 8)

Phase 8 delivers consent-based customer communication behind a swappable `MessagingProvider` abstraction, with free Google Wallet pass push notifications as the default zero-cost channel.

### Messaging Providers Setup

Configure the outbound messaging backend via `MESSAGING_PROVIDER` in `.env`:

- **`console`** (Default in `development` / `test`): Prints formatted outbound messages directly to structured logs without making external network calls.
- **`memory`**: In-memory test spy capturing sent messages for deterministic unit tests.
- **`baileys` (Development Only — WAHA / Baileys Adapter)**: Dispatches messages through a self-hosted WAHA HTTP bridge (`WAHA_BASE_URL`, `WAHA_API_KEY`) using a dedicated spare SIM.
  > **PRODUCTION WARNING:** Unofficial WhatsApp automation libraries (Baileys / WAHA) violate Meta's Terms of Service and carry severe SIM/number ban risk. `BaileysMessagingProvider` and `createMessagingProvider()` are **hard-disabled and throw immediately whenever `NODE_ENV=production`**.
- **`cloudapi`** (Production): Official Meta WhatsApp Cloud API (`WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`).
- **`manual`** (Production Zero-Cost Fallback): Generates pre-filled `https://wa.me/<phone>?text=...` links so staff can send approved messages manually for free.
- **`wallet` (Free Channel)**: Pushes `TEXT_AND_NOTIFY` notifications directly to customers' saved Google Wallet loyalty passes via Google Wallet `addMessage` API (skipping customers who have not saved a Wallet pass).

### Marketing Consent Policy & Optional Phone OTP

- **Explicit Opt-In & Audit Trail**: Marketing consent (`marketing_consent`, `consent_at`, `consent_source`) is recorded at enrollment and updated via `PATCH /api/v1/public/cards/:publicId/consent`. Every transition is immutably logged to `consent_history`.
- **Zero-Exception Opt-Out**: Segment previews and `CampaignSendingWorker` both enforce `isCustomerEligibleForMarketing` (consent active, non-deleted, valid Egyptian phone). If a customer opts out between scheduling and execution, the worker excludes them immediately.
- **Optional Phone OTP (`PHONE_OTP_ENABLED=false` by default)**: When enabled, public joins require a 6-digit verification code sent via `MessagingProvider`, hashed with HMAC-SHA256 in Redis with 5-minute expiry, 60-second resend cooldown, and 3-attempt lockout.

### Available Phase 8 Endpoints

| Method                     | Path                                     | Auth Role               | Description                                                  |
| -------------------------- | ---------------------------------------- | ----------------------- | ------------------------------------------------------------ |
| `GET` / `POST`             | `/api/v1/campaigns`                      | `owner`, `manager`      | List paginated campaigns / create draft campaign             |
| `GET` / `PATCH` / `DELETE` | `/api/v1/campaigns/:id`                  | `owner`, `manager`      | View, update (draft), or delete (draft/cancelled) campaign   |
| `POST`                     | `/api/v1/campaigns/:id/schedule`         | `owner`, `manager`      | Schedule campaign for future ISO 8601 datetime               |
| `POST`                     | `/api/v1/campaigns/:id/cancel`           | `owner`, `manager`      | Cancel draft or scheduled campaign                           |
| `GET`                      | `/api/v1/campaigns/:id/preview`          | `owner`, `manager`      | Preview eligible audience count and sample recipients        |
| `POST`                     | `/api/v1/campaigns/:id/send`             | `owner`, `manager`      | Check monthly plan quota and queue campaign dispatch (`202`) |
| `GET`                      | `/api/v1/campaigns/:id/sends`            | `owner`, `manager`      | View paginated per-recipient delivery log                    |
| `PATCH`                    | `/api/v1/public/cards/:publicId/consent` | Public (unguessable ID) | Customer self-service opt-in / opt-out                       |
| `POST`                     | `/api/v1/public/otp/send`                | Public (rate limited)   | Request optional 6-digit phone verification OTP              |
| `POST`                     | `/api/v1/public/otp/verify`              | Public (rate limited)   | Verify OTP and issue temporary verification token            |

## Compliance, Privacy Operations & Hardening (Phase 9)

Phase 9 adds PDPL-aligned privacy operations, configurable retention, abuse protection, security hardening, and load-test/DR verification. Details on legal and retention decisions are recorded in [0001-pdpl-compliance-and-retention.md](docs/decisions/0001-pdpl-compliance-and-retention.md).

### Privacy & Data Subject Operations

1. **Public Data Requests (`POST /api/v1/public/cards/:publicId/data-request`)**:
   - Customers holding an unguessable card `publicId` can request `export` or `delete` (rate-limited to 10 requests per 15 minutes per IP).
   - Duplicate `pending`/`processing` requests of the same type return `409 Conflict`.
2. **Owner Request Handling (`GET /api/v1/privacy/requests`, `POST /api/v1/privacy/requests`)**:
   - Strictly `owner`-only and tenant-scoped.
   - **Export**: Returns structured JSON with customer profile, policy/consent versions, cards, `consent_history`, and `privacy_requests`.
   - **Deletion**: Atomically anonymizes the customer (`Deleted Customer`, random `anon_<hex>` placeholder phone, scrubs IP/User-Agent metadata from `consent_history` and `privacy_requests`) and emits `customer.deleted` to revoke card tokens and deactivate Google Wallet passes while keeping aggregate `transactions` analytics consistent.
3. **Retention & Legal Holds**:
   - Background `RetentionScheduler` runs at `RETENTION_JOB_INTERVAL_MS` (default `86400000` ms / 24h) using defaults `RETENTION_INACTIVE_CUSTOMER_DAYS=730`, `RETENTION_AUDIT_LOG_DAYS=365`, `RETENTION_MESSAGE_LOG_DAYS=180`.
   - Active business- or customer-scoped `legal_holds` and customers with pending `export` requests are excluded from cleanup.
4. **Security Hardening & Operations**:
   - Strict Helmet CSP/HSTS/Frameguard headers, CORS origin allowlisting (wildcard stripped in production), `HttpOnly` + `SameSite=Lax` (+ `Secure` in prod) auth cookies, Redis brute-force lockouts (`LOCKOUT_MAX_ATTEMPTS`, `LOCKOUT_WINDOW_SECONDS`), and stamping anomaly alerts (`ANOMALY_RAPID_STAMP_MAX`).
   - `/docs` and `/openapi.json` are disabled by default when `NODE_ENV=production` (`ENABLE_API_DOCS` override).
   - Load test suite (`npm run test:load`): [phase-9-load-test-results.md](docs/benchmarks/phase-9-load-test-results.md).
   - Backup & restore drill runbook: [backup-restore-drill.md](docs/operations/backup-restore-drill.md).

### Available Phase 9 Endpoints

| Method | Path                                          | Auth Role               | Description                                                     |
| ------ | --------------------------------------------- | ----------------------- | --------------------------------------------------------------- |
| `POST` | `/api/v1/public/cards/:publicId/data-request` | Public (unguessable ID) | Submit customer data `export` or `delete` request               |
| `GET`  | `/api/v1/privacy/requests`                    | `owner`                 | List paginated privacy requests for the active business         |
| `POST` | `/api/v1/privacy/requests`                    | `owner`                 | Approve/reject pending request or initiate direct export/delete |

## Interactive Documentation

- **Swagger UI**: `http://localhost:4000/docs`
- **OpenAPI 3.0 Spec**: `http://localhost:4000/openapi.json`

## Production Hosting & Docker Deploy (Phase 10)

### 1. Build & Run Compiled Output

- `npm run build`: Compiles `src/` via `tsconfig.build.json` and rewrites `@/*` path aliases via `tsc-alias` into `dist/`.
- `npm start`: Runs `node dist/server.js` directly with zero TypeScript runtime overhead.
- `npm run start:migrate`: Runs compiled Drizzle migrations (`node dist/db/migrate.js`) against `DATABASE_URL_UNPOOLED` (or `DATABASE_URL`), then starts `dist/server.js`.

### 2. Free-Tier Hosting Blueprints

- **Staging (Render Free Tier):** Configured via [render.yaml](render.yaml) (`runtime: docker`, `healthCheckPath: /api/v1/health`). Because Render free web services sleep after 15 minutes of inactivity, configure an external uptime monitor (Step 10.5) to ping `GET /api/v1/health` every 10–14 minutes during active testing.
- **Production (Oracle Cloud Always Free VM / Docker Compose):** Build and run with [docker-compose.prod.yml](docker-compose.prod.yml) and `.env.production.local`:
  ```bash
  docker compose -f docker-compose.prod.yml up -d --build
  ```
- **CI/CD & Rollback Runbook:** Automated test, Docker image build, pre-migration Neon branch backup, migration, and rollback procedures are documented in [deploy-and-rollback-runbook.md](docs/operations/deploy-and-rollback-runbook.md) and defined in [.github/workflows/ci.yml](.github/workflows/ci.yml) + [.github/workflows/deploy.yml](.github/workflows/deploy.yml).
- **Monitoring & Alerting:** Sentry error tracking (strict PII scrubbing, zero-trace free-tier default), uptime health probes ([.github/workflows/uptime-monitor.yml](.github/workflows/uptime-monitor.yml)), and bounded container log rotation are documented in [monitoring-and-alerts.md](docs/operations/monitoring-and-alerts.md).
- **Smoke Suite & Pilot Onboarding:** Run `npm run test:smoke -- --url <URL> [--check-docs-disabled]` to execute the live end-to-end smoke flow (health, register, sign-in, brand, program, publish, join, lookup, stamp, Google Wallet link, analytics). See [pilot-onboarding-checklist.md](docs/operations/pilot-onboarding-checklist.md) before onboarding the first shops.
- **Graceful Shutdown:** On `SIGTERM` / `SIGINT`, `src/server.ts` executes an idempotent shutdown closing schedulers, job runners, HTTP connections, Postgres (`closeDb`), and Redis (`closeRedis`) exactly once.

## Prerequisites

- Node.js 20+
- Docker & Docker Compose
