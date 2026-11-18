# Phase 6 - Analytics

**Status:** [ ] not started | **Depends on:** Phase 4 (data) | **Modules:** analytics (read-only)

**Goal:** retention insights for owners and managers.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

Architecture note: `analytics` is the documented exception allowed to read across tables through its own read-only query files; it never writes (`ARCHITECTURE.md` section 5).

## Steps

### 6.1 Overview KPIs
- Customers, new customers, visits, stamps, redemptions, with period comparison.
- Unit tests: period math, percentage change edge cases (zero baseline).

### 6.2 Visits over time
- By day/week, optionally by branch.
- Unit tests: bucketing, timezone handling (Africa/Cairo), empty ranges.

### 6.3 Inactive and near-reward customers
- Customers with no visit for N days; customers within X stamps of a reward.
- Unit tests: threshold parameters, ordering, pagination.

### 6.4 Staff performance
- Stamps and redemptions per staff, voids, suspicious patterns (for example many stamps in short time).
- Unit tests: aggregation, anomaly rule.

### 6.5 Reward statistics
- Rewards issued, redeemed, outstanding; average visits to reward.
- Unit tests: aggregation correctness.

### 6.6 Performance
- Indexes validated with `EXPLAIN`, optional short-TTL Redis cache invalidated on `card.stamped`.
- Unit tests: cache key building, invalidation handler.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /api/v1/analytics/overview | owner/manager | KPIs |
| GET | /api/v1/analytics/visits | owner/manager | Time series |
| GET | /api/v1/analytics/inactive-customers | owner/manager | Win-back list |
| GET | /api/v1/analytics/staff | owner/manager | Per-staff activity |
| GET | /api/v1/analytics/rewards | owner/manager | Reward stats |
| GET | /api/v1/analytics/branches | owner | Branch comparison |

## Integration test suite (phase gate)
- Seeded dataset yields exactly the expected numbers on every endpoint.
- Manager only sees their own branches; owner sees all; employee gets 403.
- Cross-tenant: shop A analytics never include shop B rows.
- Invalid date ranges rejected; large ranges capped.
- Cache invalidates after a new stamp.
- Regression: Phases 0 to 5 green.

## Docs to update
OpenAPI (query params, response shapes), README (metric definitions).

## Exit criteria
All 6.x steps closed, integration + regression green, phase report (summary + routes) sent, owner approval.
