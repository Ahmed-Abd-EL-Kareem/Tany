# Phase 9 - Compliance and hardening

**Status:** [x] completed | **Depends on:** Phases 3, 8 | **Modules:** compliance, customers, cards, audit, platform

**Goal:** privacy compliance and production safety before real merchants use the system. Egyptian legal advice on Personal Data Protection Law No. 151 of 2020 is an owner task running alongside this phase.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### 9.1 Export and deletion [Completed - commit eaf3c95]
- Customer data export (JSON) and deletion/anonymization per the legal decision; keeps aggregate stats; emits `customer.deleted` so wallet objects and cards are cleaned.
- Unit tests: export contains only the customer's data; anonymization irreversible; event emitted.
- Migration: `0021_chunky_starjammers.sql`

### 9.2 Consent and policy versioning [Completed - commit ca457b8]
- Store which privacy-policy and consent text version a customer accepted.
- Unit tests: version recorded on join and on consent change.
- Migration: `0022_volatile_randall.sql`

### 9.3 Retention [Completed - commit 9c73baf]
- Configurable retention for inactive customers and logs; scheduled cleanup job.
- Unit tests: cutoff calculation, job selection, no deletion of data under legal hold.
- Migration: `0023_bored_tomorrow_man.sql`

### 9.4 Security review [Completed - commit c4c5fc4]
- OWASP checklist, dependency audit, headers, CORS, cookie flags, secret scan, input fuzz on public routes.
- Unit tests: header and CORS config tests; regression tests for each finding.

### 9.5 Abuse and brute-force tuning [Completed - commit 252706d]
- Tune rate limits, lockouts, anomaly alerts for stamping patterns.
- Unit tests: limiter configs, anomaly rules, audit trail and lockout security.

### 9.6 Performance and resilience [Completed - commit 8f7b590]
- Load test the stamp path and public join; define backup/restore with Neon and a tested restore drill.
- Load test suite: `scripts/load-test.ts` (`npm run test:load`)
- Results: `docs/benchmarks/phase-9-load-test-results.md`
- Backup & Restore Runbook: `docs/operations/backup-restore-drill.md`

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | /api/v1/public/cards/:publicId/data-request | none (unguessable id) | Customer export/delete request |
| GET/POST | /api/v1/privacy/requests | owner | Handle data requests |

## Integration test suite (phase gate)
- Deletion anonymizes or removes all personal data (customer, card, wallet link) while aggregate analytics stay consistent.
- Export contains only the requesting customer's data.
- Security headers present; CORS rejects unknown origins; cookies flagged correctly.
- Retention job removes only eligible data.
- Load test thresholds met (documented numbers).
- Regression: Phases 0 to 8 green.

## Docs to update
OpenAPI, README (privacy operations), `docs/decisions/` (legal choices, retention periods).

## Exit criteria
All 9.x steps closed, integration + regression green, owner confirms legal items status, phase report (summary + routes) sent, owner approval.
