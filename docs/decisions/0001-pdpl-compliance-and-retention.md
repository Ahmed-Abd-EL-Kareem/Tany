# Decision Record 0001: PDPL Compliance, Anonymization & Retention Policies

**Date:** 2026-11-26  
**Status:** Implemented (Pending Owner Legal Counsel Sign-Off on Egyptian Law No. 151 of 2020)  
**Phase:** Phase 9 — Compliance and Hardening

---

## 1. Context

Before onboarding pilot merchants in Egypt, Tany must support customer data subject rights (export and erasure), consent/policy traceability, and bounded data retention aligned with Egypt's Personal Data Protection Law (PDPL) No. 151 of 2020, while preserving accurate merchant operational analytics and financial/audit integrity.

## 2. Decisions

### A. Irreversible Anonymization over Physical Row Deletion (`customer.deleted`)
- **Decision:** Customer erasure (`POST /api/v1/privacy/requests` or automated retention cleanup) performs **irreversible PII anonymization** rather than hard-deleting `customers` or `transactions` rows.
- **Behavior:**
  - `customers`: `name` becomes `'Deleted Customer'`, `phone` is replaced with a cryptographically random `anon_<32-hex>` placeholder, `notes`, `consentAt`, `consentSource`, `privacyPolicyVersion`, and `consentTextVersion` are cleared (`null`), `marketingConsent` is set to `false`, and `deletedAt` is stamped.
  - Request metadata PII (`ipAddress`, `userAgent`) is scrubbed from `consent_history` and `privacy_requests`.
  - After transaction commit, `customer.deleted` is emitted:
    - `cards` revokes `cardTokenHash` (`revoked_<uuid>`) so physical/QR tokens stop resolving (`404`).
    - `wallet` marks `wallet_objects` `INACTIVE`, clears `googleSaveUrl`, and enqueues remote Google Wallet `patchObject({ state: 'INACTIVE' })`.
    - `audit` records a `customer.deleted` audit event.
- **Rationale:** Preserves referential integrity for historical stamp/redemption `transactions` and keeps aggregate shop KPIs (`visits`, `stamps`, `redemptions`) accurate without retaining personal data.

### B. Privacy Policy & Consent Text Versioning
- **Decision:** Store `privacyPolicyVersion` and `consentTextVersion` on both `customers` and every immutable `consent_history` entry.
- **Defaults:** `PRIVACY_POLICY_VERSION=2026-11-v1`, `CONSENT_TEXT_VERSION=2026-11-v1` (overridable via env or per-request payload on public join and consent updates).

### C. Configurable Retention Periods & Legal Hold Precedence
- **Decision:** Provide global defaults in `.env` with per-business overrides in `retention_policies` and override protection via `legal_holds`:
  - **Inactive Customers:** `730` days (24 months; minimum configurable `30` days). Measured from latest card activity (`lastVisitAt`) or customer `createdAt`.
  - **Audit Logs:** `365` days (12 months; minimum configurable `30` days).
  - **Message Logs:** `180` days (6 months; minimum configurable `7` days).
- **Safeguards:**
  - Business-scoped legal holds skip the entire tenant during cleanup.
  - Customer-scoped legal holds and customers with pending `export` requests are excluded from anonymization and from audit/message log purging for that customer.

### D. Production Security Defaults
- Swagger UI (`/docs`) and OpenAPI JSON (`/openapi.json`) are disabled by default when `NODE_ENV=production` unless `ENABLE_API_DOCS=true`.
- Wildcard `*` CORS origins are stripped in production (`credentials: true`), and Better Auth session cookies enforce `HttpOnly`, `SameSite=Lax`, and `Secure` in production.

## 3. Open Owner Action
- Confirm Egyptian legal counsel review of PDPL Law No. 151 of 2020 retention windows (`730d` / `365d` / `180d`) and anonymization wording before pilot launch.
