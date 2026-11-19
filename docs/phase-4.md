# Phase 4 - Stamps, redemptions, transactions (core engine)

**Status:** [x] completed | **Depends on:** Phase 3 | **Modules:** stamps, cards (lookup), staff (limits), audit

**Goal:** secure, auditable, concurrency-safe stamping and rewards.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`. This phase is security- and concurrency-critical: plan with the highest thinking level.

## Steps

### [x] 4.1 Card lookup
- Lookup by card token or phone, scoped to the tenant (and branch where relevant). Returns minimal data for the POS screen.
- Unit tests: token and phone paths, tenant scoping, not-found handling, no cross-business leakage.

### [x] 4.2 Stamp engine
- Atomic DB update + transaction insert in one DB transaction; required idempotency key; per-card cooldown (Redis); per-staff daily limit; branch authorization; emits `card.stamped`.
- Unit tests: idempotent replay returns the original result; cooldown rejection; daily limit; branch scope; event emitted after commit only.

### [x] 4.3 Reward threshold logic
- Reward becomes available at threshold; supports multiple rewards if qty crosses thresholds; configurable carry-over.
- Unit tests: table-driven thresholds (exact, over, qty > 1), counters correct.

### [x] 4.4 Redemption flow
- Redeem an available reward, decrement rewards, record a transaction, emit `card.redeemed`.
- Unit tests: no reward available, double redeem, idempotency, permissions.

### [x] 4.5 Void
- Manager/owner only, reason required, compensating transaction (never deletes history), emits `stamp.voided`.
- Unit tests: void restores counters, cannot void twice, cannot void a redeemed-consumed stamp inconsistently (defined in the plan), role checks.

### [x] 4.6 Transactions list and audit
- Filterable history (date, branch, staff, type), pagination; audit entries for voids and limit breaches.
- Unit tests: filter combinations, pagination bounds, role scope (manager sees own branches).

### [x] 4.7 Concurrency tests
- Parallel stamps and duplicate submits against real Postgres/Redis.
- Unit/integration: 50 parallel requests never exceed correct totals; no negative counters.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /api/v1/cards/lookup?token= or ?phone= | employee+ | Find a card |
| POST | /api/v1/stamps | employee+ | Add stamp(s), idempotency key required |
| POST | /api/v1/stamps/:txId/void | manager+ | Void a stamp |
| POST | /api/v1/redemptions | employee+ | Redeem a reward |
| GET | /api/v1/transactions | owner/manager | Filterable history |

## Integration test suite (phase gate)
- Duplicate idempotency key does not double-stamp and returns the same response.
- Cooldown blocks rapid repeat stamps; per-staff daily limit enforced.
- Employee assigned to branch A cannot stamp at branch B.
- Reward available exactly at the threshold; redemption consumes it; double redeem rejected.
- Void restores counters and writes an audit entry; second void rejected.
- 50 parallel stamp requests on one card produce the exact expected count.
- A card token from shop A is rejected by shop B (cross-tenant).
- Suspended or expired business blocked (hook ready for Phase 7).
- Regression: Phases 0 to 3 green.

## Docs to update
OpenAPI (including idempotency header/field and error codes), README (stamp rules).

## Exit criteria
All 4.x steps closed, integration + concurrency + regression green, phase report (summary + routes) sent, owner approval.
