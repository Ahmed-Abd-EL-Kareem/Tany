# Phase 5 - Google Wallet integration

**Status:** [ ] not started | **Depends on:** Phase 4 | **Modules:** wallet, cards, programs, brand, jobs

**Goal:** cards in Google Wallet, branded per shop and updated automatically after each stamp. Apple Wallet is NOT in this phase (paid account).

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Prerequisites (owner, free)
- Google Cloud project + service account with Wallet API enabled; Google Pay & Wallet Console issuer account (starts in demo mode; request publishing access early); env vars in `PROJECT_PLAN.md`.

## Steps

### 5.1 Wallet client interface and config
- `WalletClient` interface with a Google implementation and a fake for tests; config validation for issuer id, service account, private key.
- Unit tests: config validation, fake client contract tests.

### 5.2 Class per program
- Create/update a wallet class from program + brand (logo, background color, text). Store the class id.
- Unit tests: class payload mapping from brand tokens; idempotent create; update on change.

### 5.3 Object and Save link
- Create object per card; generate signed "Save to Google Wallet" JWT link; barcode = card token.
- Unit tests: JWT claims and expiry, object payload fields, barcode value.

### 5.4 Update on stamp/redeem/void
- Subscribe to `card.stamped`, `card.redeemed`, `stamp.voided`, `brand.updated`; enqueue update jobs with retries and backoff. Never inline in the stamp transaction.
- Unit tests: handler enqueues exactly one job; job maps DB state to object patch; retry/backoff config.

### 5.5 Callbacks and degradation
- Optional save/delete callback route with signature verification; if wallet API fails, stamping still succeeds and the browser fallback card still works; failed updates are logged and retried.
- Unit tests: signature verification, failure isolation, status tracking of wallet sync.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /api/v1/public/cards/:publicId/google-wallet | none (unguessable id) | Returns the Save-to-Wallet link |
| POST | /api/v1/google/callback | signature | Wallet save/delete events (if enabled) |

## Integration test suite (phase gate, with the fake wallet client)
- Join then request the wallet link: link contains the right class/object ids.
- Stamping enqueues a wallet update; the job applies the correct stamp count to the fake client.
- Simulated wallet API failure does not fail the stamp request; job retries and eventually succeeds.
- Brand change triggers class styling update.
- Callback with invalid signature rejected.
- Regression: Phases 0 to 4 green.
- **Manual test (owner):** real Android device in demo mode: save the card, stamp it, watch it update.

## Docs to update
OpenAPI, README (Google Wallet setup guide).

## Exit criteria
All 5.x steps closed, integration + regression green, manual device test noted, phase report (summary + routes) sent, owner approval.
