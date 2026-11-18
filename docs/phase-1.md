# Phase 1 - Authentication and tenancy

**Status:** [x] completed | **Depends on:** Phase 0 | **Modules:** auth, business (creation only), audit (minimal), platform/tenant-context, middleware

**Goal:** users, shops, roles, and secure sessions with Better Auth; the tenant context every later module relies on.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### 1.1 Better Auth setup
- Postgres adapter via Drizzle, email + password, session cookies (httpOnly, secure, sameSite), mounted **before** `express.json()`. Pin the library version.
- Unit tests: config builder produces expected options per environment; cookie flags correct in production.

### 1.2 Organization plugin (shops)
- Shop = organization. Roles: owner, manager, employee. Active-organization switching.
- Unit tests: role mapping helpers; permission matrix function returns expected booleans.

### 1.3 Superadmin
- Admin plugin or superadmin role; idempotent seed script from `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD`.
- Unit tests: seed is idempotent (second run makes no change); refuses to run with weak/missing password.

### 1.4 register-business flow
- One transaction: create user, organization, `businesses` row (unique slug), default branch placeholder, owner membership. Emit `business.registered`.
- Unit tests: slug generation and collision handling; rollback on failure; event emitted once.

### 1.5 Auth, tenant, and role middleware
- `AsyncLocalStorage` tenant context `{ userId, businessId, role, branchIds }`; `requireAuth`, `requireRole(...)`, `requireSuperadmin`.
- Unit tests: guard allows/denies per role; context missing returns 401; wrong business returns 403.

### 1.6 Rate limiting
- Redis-backed limiter on auth routes; configurable via env.
- Unit tests: limiter configuration; key generation per IP+route; lockout window behavior with mocked Redis.

### 1.7 Password reset and email verification
- Email sender abstraction: Brevo in prod, console logger in dev.
- Unit tests: token expiry, one-time use, sender selection by env.

### 1.8 GET /me
- Returns user, role, active business (brand added in Phase 2).
- Unit tests: response shape per role; no sensitive fields leaked.

### 1.9 OpenAPI for Better Auth endpoints
- Document `/api/auth/*` endpoints alongside ours (generated or hand-registered).
- Unit tests: spec contains the documented auth paths.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | /api/v1/auth/register-business | none | Create owner + shop |
| GET | /api/v1/me | any user | Current user, role, active business |
| * | /api/auth/* | Better Auth | Sign in/out, session, password reset, verification, org switching |

## Integration test suite (phase gate)
- [x] Register -> login -> `/me` returns the right user, role, and business.
- [x] Wrong password rejected; repeated failures hit the rate limit.
- [x] Employee role blocked from an owner-only test route; owner allowed.
- [x] A user cannot activate a business they are not a member of (tenant 403).
- [x] Two shops registered: each `/me` shows only its own business.
- [x] Superadmin seed idempotent; superadmin guard works.
- [x] Password reset full flow with console email capture.
- [x] Regression: all Phase 0 tests still pass.

## Docs to update
OpenAPI (auth routes), README (auth env vars), `.env.example`.

## Exit criteria
All 1.x steps closed, integration + regression green, phase report (summary + routes) sent, owner approval.
