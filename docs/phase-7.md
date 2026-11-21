# Phase 7 - Super admin and subscriptions

**Status:** [x] completed | **Depends on:** Phases 2 to 4 | **Modules:** subscriptions, admin, business (status), audit

**Goal:** run the SaaS: plans, manual subscriptions, enforced limits, suspensions, platform stats.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### 7.1 Plans [COMPLETED]
- Plans CRUD (superadmin): name, price_egp, limits (branches, staff, programs, features flags). Owner can list plans.
- Unit tests: limits schema validation, default trial plan assignment on `business.registered`.
- Commit: `1240059`

### 7.2 Subscriptions (manual billing) [COMPLETED]
- Superadmin activates/extends after InstaPay/bank transfer (payment method + note); status machine: trial, active, grace, expired, cancelled; expiry job.
- Unit tests: state machine transitions, period calculation, grace logic, expiry job selection.
- Commit: `0eb67aa`

### 7.3 Limit enforcement [COMPLETED]
- Replace the permissive hooks from Phases 2 to 4: block creating the N+1th branch/staff/program; feature flags gate features.
- Unit tests: table-driven limits per plan, error code and message, hook wiring in each module.
- Commit: `a4fd924`

### 7.4 Suspend and reactivate [COMPLETED]
- Suspended or expired business: login blocked for its users, stamping blocked, public join blocked; emit events; sessions revoked.
- Unit tests: status gate function, event emission, public join behavior.
- Commit: `89d43d8`

### 7.5 Admin shop views and stats [COMPLETED]
- Shop list/detail with filters, platform KPIs (shops, active subscriptions, stamps per day), audit log viewer.
- Unit tests: filters, KPI aggregation, pagination.
- Commit: `12b020c`

### 7.6 Impersonation [COMPLETED]
- Superadmin acts as a shop user for support; mandatory audit entry with reason; time-limited session.
- Unit tests: audit always written, expiry, non-superadmin denied.
- Commit: `eebb8f8`

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /api/v1/plans | owner | Available plans |
| GET | /api/v1/subscription | owner | Current subscription |
| CRUD | /api/v1/admin/plans | superadmin | Manage plans |
| GET | /api/v1/admin/businesses, /businesses/:id | superadmin | Shops |
| PATCH | /api/v1/admin/businesses/:id | superadmin | Suspend/reactivate |
| POST | /api/v1/admin/businesses/:id/subscription | superadmin | Activate/extend plan |
| GET | /api/v1/admin/stats | superadmin | Platform KPIs |
| GET | /api/v1/admin/audit-logs | superadmin | Audit trail |
| POST | /api/v1/admin/impersonate/:userId | superadmin | Support access (logged) |

## Integration test suite (phase gate)
- Every `/admin/*` route returns 403 for owner/manager/employee and 401 for anonymous.
- The N+1th branch, staff member, and program are rejected per plan; upgrading the plan allows them immediately.
- Expired subscription blocks stamping and public join; reactivation restores them.
- Suspended shop users cannot log in; existing sessions are revoked.
- Impersonation writes an audit log entry containing actor, target, and reason.
- Regression: Phases 0 to 6 green (limits must not break earlier tests; test fixtures get a default plan).

## Docs to update
OpenAPI (admin tag, limit error codes), README (billing procedure for manual payments).

## Exit criteria
All 7.x steps closed, integration + regression green, phase report (summary + routes) sent, owner approval.
