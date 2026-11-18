# PROJECT_PLAN.md

Technical plan for the **Tany** backend (package name `tany-api`). Architecture is in `ARCHITECTURE.md`, rules in `PROJECT_RULES.md`, phases in `PROJECT_PHASES.md` and `phases/phase-N.md`.

## 1. Stack (all free)
| Concern | Choice |
|---|---|
| Runtime / language | Node.js 20+, TypeScript (strict) |
| HTTP framework | Express |
| API style | REST, base path `/api/v1` |
| Validation | Zod |
| API docs | OpenAPI generated from Zod (`@asteasolutions/zod-to-openapi`) + `swagger-ui-express` at `/docs` |
| Auth | Better Auth (+ `organization` plugin, + `admin` plugin) |
| Database | Postgres. Dev: Docker. Prod: Neon (free) |
| ORM / migrations | Drizzle ORM + drizzle-kit |
| Cache / rate limit / queues | Redis via `ioredis`. Dev: Docker. Prod: Upstash (TCP `rediss://`). Verify Upstash free limits and BullMQ compatibility before relying on queues; fall back to `node-cron` if the command quota is a problem |
| Jobs | BullMQ (or node-cron fallback) |
| Wallet | Google Wallet API first (`googleapis`/`jsonwebtoken`). Apple later (`passkit-generator`, paid account) |
| QR | `qrcode` |
| Files | Cloudinary free tier |
| Email | Brevo free tier |
| Messaging | `MessagingProvider` interface: Console (dev), Baileys/WAHA (dev only), WhatsApp Cloud API or wa.me (prod) |
| Logging | pino |
| Tests | Vitest + Supertest |
| CI | GitHub Actions (free) |
| Containers | Docker + docker compose |

## 2. Development tooling
| Item | Choice |
|---|---|
| IDE / agent | Google Antigravity |
| Model | Gemini 3.8 Flash (`gemini-3.8-flash`) |
| Skills | `elephant-goldfish` (Google), `typescript-lsp`, `code-simplifier`, `code-review` (Claude) |
| Where things live | `.agents/skills/`, `.agents/rules/`, `.agents/workflows/` in the repo root (see `ANTIGRAVITY_SETUP.md`) |

## 3. Environments
| Env | Postgres | Redis | Messaging |
|---|---|---|---|
| Development | Docker container | Docker container | ConsoleProvider / Baileys (spare SIM) |
| Test | Docker (separate database) | Docker (separate db index) | Fake provider |
| Production | Neon | Upstash | Cloud API / manual |

Switching dev to prod only changes `DATABASE_URL` and `REDIS_URL` (plus `NODE_ENV`). Neon requires SSL (`?sslmode=require`). Upstash uses `rediss://`. No code differences.

## 4. Docker setup
Files created in Phase 0: `Dockerfile` (multi-stage, non-root), `docker-compose.yml` (api, postgres, redis, adminer), a test profile/override, `.dockerignore`.

Reference compose sketch (adjust versions when implementing):
```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app
      POSTGRES_DB: tany
    ports: ["5432:5432"]
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d tany"]
      interval: 5s
      retries: 10
  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 10
  api:
    build: .
    env_file: .env
    depends_on:
      postgres: { condition: service_healthy }
      redis: { condition: service_healthy }
    ports: ["4000:4000"]
volumes:
  pgdata:
```
Dev `.env`: `DATABASE_URL=postgres://app:app@localhost:5432/tany`, `REDIS_URL=redis://localhost:6379`.

## 5. Data model (initial)
Better Auth owns its core tables (user, session, account, organization, member, invitation). Our tables (each owned by one module, see `ARCHITECTURE.md`):
| Table | Key columns |
|---|---|
| businesses | id, organization_id, name, slug (unique), status, plan_id |
| business_brand | business_id (unique), logo_url, logo_dark_url, favicon_url, primary, secondary, accent, background, text, radius, font_key, theme_tokens jsonb, version |
| branches | id, business_id, name, address, active |
| staff_profiles | user_id, business_id, role, branch_ids, daily_stamp_limit, active |
| programs | id, business_id, name, slug, type (stamps/points), stamps_required, reward_text, status, design jsonb |
| customers | id, business_id, name, phone, marketing_consent, consent_at, deleted_at; unique (business_id, phone) |
| cards | id, public_id (unguessable), card_token_hash, program_id, customer_id, stamps, rewards_available, last_visit_at |
| transactions | id, business_id, branch_id, card_id, staff_id, type (stamp/redeem/void), qty, idempotency_key (unique), created_at |
| plans | id, name, price_egp, limits jsonb |
| subscriptions | id, business_id, plan_id, status, period_start, period_end, payment_method, note |
| audit_logs | id, actor_id, business_id, action, target, metadata, created_at |
| campaigns / campaign_sends / message_logs | Phase 8 |
| privacy_requests / consent_history | Phase 9 |
| pass_registrations | Apple only, later |

Every tenant table has `business_id` and is always filtered by it. Indexes on `(business_id, ...)`.

## 6. Roles and permissions
| Capability | Super admin | Owner | Manager | Employee |
|---|---|---|---|---|
| Manage all shops/plans | Yes | | | |
| Brand, billing view | | Yes | | |
| Branches, staff | | Yes | Yes (own branches) | |
| Programs | | Yes | Yes | |
| Customers (read) | | Yes | Yes | Limited (lookup) |
| Stamp / redeem | | Yes | Yes | Yes (limits) |
| Void stamp | | Yes | Yes | |
| Analytics | Platform | Shop | Branch | |

## 7. Branding delivery
- `GET /api/v1/me` returns user, role, business and `brand { tokens, logoUrl, version }`.
- `GET /api/v1/public/brand/:slug` for branded login and join pages.
- Backend computes tokens (hover, foreground, soft tint) and validates contrast. Frontend applies CSS variables.

## 8. Wallet design
- One Google Wallet class per program, one object per card.
- Save link is a signed JWT created on demand.
- On stamp or redeem: update the wallet object from database values via an event + job (never inline in the stamp transaction).
- Class styling (logo, background color) comes from `business_brand`.

## 9. Documentation (Swagger/OpenAPI)
- Zod schemas are the single source for validation and docs.
- `/docs` and `/openapi.json` served in dev, optionally protected in prod.
- CI check: spec generation must succeed; routes without docs fail the build.

## 10. Testing strategy
- Unit tests after every step (Vitest).
- Integration tests after every phase (Supertest against Docker Postgres and Redis, migrations on a clean test DB).
- Mandatory cross-tenant and role tests for every tenant route.
- CI runs lint, typecheck, unit, and integration on every pull request.

## 11. Environment variables
| Variable | Dev value | Prod value | Free source |
|---|---|---|---|
| NODE_ENV | development | production | |
| PORT | 4000 | host-provided | |
| API_BASE_URL / APP_BASE_URL / CORS_ORIGINS | localhost | real URLs | |
| DATABASE_URL | docker postgres | Neon connection string | neon.tech |
| REDIS_URL | redis://localhost:6379 | Upstash `rediss://...` | upstash.com |
| BETTER_AUTH_SECRET / BETTER_AUTH_URL | generated | generated | `openssl rand -hex 64` |
| CARD_TOKEN_SECRET | generated | generated | same |
| SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD | seed | seed | |
| GOOGLE_WALLET_ISSUER_ID, _SA_EMAIL, _PRIVATE_KEY, _CLASS_PREFIX | test issuer | prod issuer | Google Cloud + Pay & Wallet Console |
| CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET | free account | same | cloudinary.com |
| BREVO_API_KEY / EMAIL_FROM | optional (log emails) | free key | brevo.com |
| MESSAGING_PROVIDER | console / baileys | cloudapi / manual | |
| RATE_LIMIT_WINDOW_MS / RATE_LIMIT_MAX / STAMP_COOLDOWN_SECONDS | defaults | tuned | |
| SENTRY_DSN | empty | optional | sentry.io free |
| Paid / later: APPLE_*, PAYMOB_*, WHATSAPP_* | empty | later | |

## 12. Risks
- Google Wallet issuer starts in demo mode; request publishing access early.
- Neon free DB scales to zero (cold starts); Upstash command quotas; free hosts that sleep. Add an uptime ping and test during real merchant hours.
- Better Auth is a young library: pin versions, read changelogs before upgrading.
- Unofficial WhatsApp libraries must never reach production.
- AI-assisted development risk: the agent may skip gates. The approval gate and verified test runs in `PROJECT_RULES.md` are the control.
- Competition: product value must be validated with pilot shops.
