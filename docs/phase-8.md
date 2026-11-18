# Phase 8 - Messaging and campaigns

**Status:** [ ] not started | **Depends on:** Phases 4, 5, 7 | **Modules:** messaging, campaigns, customers (consent), wallet (message push), jobs

**Goal:** consent-based communication behind a swappable provider, with free wallet messages as the default channel.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### 8.1 MessagingProvider interface and providers
- `send(to, template, vars)` interface. Providers: Console (dev), Baileys/WAHA (dev only, hard-disabled when `NODE_ENV=production`), CloudApi/manual `wa.me` link generator (prod).
- Unit tests: provider selection by env; Baileys provider throws in production; console provider records messages.

### 8.2 Consent model
- Marketing consent with timestamp and source, opt-out, consent history; only consenting customers are ever targeted.
- Unit tests: consent transitions, history entries, eligibility function.

### 8.3 Optional phone OTP (feature flag, off by default)
- OTP via the provider, rate limited, short expiry, hashed codes.
- Unit tests: code generation and verification, expiry, attempt limits.

### 8.4 Campaigns
- Create, edit, schedule, cancel; audience segments (inactive N days, near reward); preview audience count.
- Unit tests: segment queries via module APIs, state machine, scheduling validation.

### 8.5 Sending worker
- Queue worker with per-plan quotas, rate limits, retries with backoff, per-recipient send log, idempotent sends.
- Unit tests: quota enforcement, retry policy, no duplicate sends on retry.

### 8.6 Wallet message push
- Free channel: Google Wallet add-message API for consenting customers who saved the card.
- Unit tests: payload mapping, skip customers without wallet object.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| CRUD | /api/v1/campaigns | owner/manager | Campaigns |
| POST | /api/v1/campaigns/:id/send, /schedule, /cancel | owner/manager | Execute |
| GET | /api/v1/campaigns/:id/sends | owner/manager | Delivery log |
| PATCH | /api/v1/public/cards/:publicId/consent | none (unguessable id) | Opt in/out |

## Integration test suite (phase gate)
- Only customers with marketing consent are targeted; opt-out immediately excludes them.
- Quota exceeded stops the send and reports it; plan upgrade lifts it.
- Failures retried then logged; no duplicate delivery after retry.
- Baileys provider refuses to start with `NODE_ENV=production`.
- Wallet message push reaches the fake client for eligible customers only.
- Cross-tenant: shop A cannot see or run shop B campaigns.
- Regression: Phases 0 to 7 green.

## Docs to update
OpenAPI, README (provider setup, warning about unofficial libraries, consent policy).

## Exit criteria
All 8.x steps closed, integration + regression green, phase report (summary + routes) sent, owner approval.
