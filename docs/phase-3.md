# Phase 3 - Programs, customers, cards, public join

**Status:** [x] completed | **Depends on:** Phase 2 | **Modules:** programs, customers, cards, public

**Goal:** loyalty programs and customer enrollment without an app.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### [x] 3.1 Programs CRUD and lifecycle
- Create/update, publish/archive, slug generation, stamps_required and reward config, plan-limit hook, design jsonb for card appearance.
- Unit tests: lifecycle state machine (draft -> published -> archived), validation of thresholds, tenant scoping.

### [x] 3.2 Join QR generation
- PNG/SVG QR pointing to the public join URL of a program.
- Unit tests: URL building from config, output format selection.

### [x] 3.3 Public join flow
- Name + phone (Egyptian number normalization to E.164) + marketing consent flag; creates customer (dedupe on business+phone) and card. Only published programs joinable.
- Unit tests: phone normalization cases, dedupe returns existing card, consent stored with timestamp, unpublished program rejected.

### [x] 3.4 Card tokens and public ids
- Random card token (stored hashed), unguessable `public_id`; token shown only in the card view/wallet barcode.
- Unit tests: token entropy/length, hashing verification, uniqueness handling.

### [x] 3.5 Browser fallback card
- Public card state endpoint returning stamps, goal, reward text, and brand.
- Unit tests: response shape, unknown id 404, no personal data beyond what the card owner needs.

### [x] 3.6 Customers (merchant side)
- List/search/filter, detail with notes, CSV export (owner only).
- Unit tests: search and pagination logic, CSV escaping, role checks.

### [x] 3.7 Abuse protection on public join
- Redis rate limits per IP and per phone; basic bot protection (honeypot field).
- Unit tests: limiter keys, honeypot rejection.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| CRUD | /api/v1/programs, /programs/:id | owner/manager | Manage programs |
| POST | /api/v1/programs/:id/publish, /archive | owner/manager | Lifecycle |
| GET | /api/v1/programs/:id/qr | owner/manager | QR image |
| GET | /api/v1/public/join/:programSlug | none | Program + brand info for join page |
| POST | /api/v1/public/join/:programSlug | none | Enroll customer, create card |
| GET | /api/v1/public/cards/:publicId | none (unguessable id) | Browser fallback card |
| GET | /api/v1/customers | owner/manager | List/search/filter |
| GET/PATCH | /api/v1/customers/:id | owner/manager | Detail/notes |
| GET | /api/v1/customers/export | owner | CSV |

## Integration test suite (phase gate)
- [x] Join creates exactly one customer and one card; joining again with the same phone returns the same card.
- [x] Invalid or non-Egyptian-format phone handled per spec; honeypot blocks bots.
- [x] Unpublished or archived program cannot be joined.
- [x] QR endpoint returns a valid image whose URL matches the program slug.
- [x] Cross-tenant: shop A cannot list, read, or export shop B customers or programs.
- [x] Join rate limit triggers after the configured threshold.
- [x] Regression: Phases 0 to 2 green.

## Docs to update
OpenAPI, README (public flow description).

## Exit criteria
All 3.x steps closed, integration + regression green, phase report (summary + routes) sent, owner approval.
