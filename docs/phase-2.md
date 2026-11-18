# Phase 2 - Business, branches, staff, branding

**Status:** [ ] not started | **Depends on:** Phase 1 | **Modules:** business, branches, staff, brand, audit

**Goal:** complete shop setup and per-shop branding delivered through the API so every user of a shop sees that shop's brand after login.

> Per step: plan (`elephant-goldfish`) -> WAIT for approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> lint/typecheck/test -> `code-review` -> OpenAPI -> commit -> step report. See `PROJECT_RULES.md`.

## Steps

### 2.1 Business profile
- Get/update shop profile (name, contact, locale). Slug immutable after creation (or controlled change).
- Unit tests: update validation; non-owner denied; slug rules.

### 2.2 Branches CRUD
- Tenant-scoped CRUD, deactivate instead of delete, plan-limit hook (permissive until Phase 7).
- Unit tests: tenant scoping in service, deactivate behavior, limit hook invoked.

### 2.3 Staff management
- Create/invite manager or employee, assign branches, per-staff daily stamp limit, deactivate, reset password.
- Deactivated staff cannot log in or act.
- Unit tests: role assignment rules (manager cannot create owner), branch scope validation, limit validation, deactivation.

### 2.4 Brand tables and validation
- Brand schema; hex validation; WCAG contrast check for text on primary/background; font key allowlist.
- Unit tests: contrast calculator edge cases, hex normalization, rejected combinations, allowlist.

### 2.5 Derived theme tokens
- Compute hover/active shades, readable foreground, soft tint; store in `theme_tokens` with an incremented `version`.
- Unit tests: deterministic tokens for fixed inputs; version increments on change only.

### 2.6 Logo and favicon upload
- Cloudinary upload (allowlist png/jpg/webp, size limit); SVG rejected (or sanitized, decided in the plan). Cloudinary client behind an interface with a fake for tests.
- Unit tests: type/size rejection, URL persisted, replacement flow.

### 2.7 `/me` with brand and public brand
- Extend `GET /me` with `brand { tokens, logoUrl, version }`; add `GET /public/brand/:slug` (only public-safe fields).
- Unit tests: response shape; unknown slug 404; no private fields exposed.

### 2.8 Audit helper and entries
- `audit` module public API `record(action, target, metadata)`; entries for staff and brand changes. Event subscribers where applicable.
- Unit tests: record shape; actor and business filled from tenant context.

## Routes added
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET/PATCH | /api/v1/business | members (GET), owner (PATCH) | Shop profile |
| GET/POST | /api/v1/branches | owner/manager | List/create branches |
| GET/PATCH/DELETE | /api/v1/branches/:id | owner/manager | Branch detail/update/deactivate |
| GET/POST | /api/v1/staff | owner/manager | List/create staff |
| PATCH/DELETE | /api/v1/staff/:id | owner/manager | Update role/branches/limits; deactivate |
| POST | /api/v1/staff/:id/reset-password | owner/manager | Reset an employee password |
| GET/PUT | /api/v1/brand | members (GET), owner (PUT) | Read/update brand |
| POST | /api/v1/brand/logo | owner | Upload logo/favicon |
| GET | /api/v1/public/brand/:slug | none | Brand for branded login/join pages |
| GET | /api/v1/me | any | Now includes brand tokens |

## Integration test suite (phase gate)
- Owner updates brand; an employee of the same shop calling `/me` sees the new tokens and version.
- Shop B never sees shop A's brand or data on any route (cross-tenant matrix).
- Low-contrast colors and invalid hex rejected with proper error codes.
- Malicious/oversized upload rejected.
- Manager cannot read or modify branches outside their scope; cannot create an owner.
- Deactivated staff cannot log in.
- Audit entries created for staff and brand changes.
- Public brand endpoint returns only public fields.
- Regression: Phases 0 and 1 green.

## Docs to update
OpenAPI (all new routes), README (Cloudinary vars), `.env.example`.

## Exit criteria
All 2.x steps closed, integration + regression green, phase report (summary + routes) sent, owner approval.
