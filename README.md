# Tany API (`tany-api`)

Backend REST API for **Tany (تاني)** — Digital loyalty stamp cards for Egyptian local businesses saved directly to customer phone wallets.

## Architecture

Tany is built as a **Modular Monolith** in Node.js and TypeScript.
Key documentation:

- [PROJECT_RULES.md](docs/PROJECT_RULES.md): Non-negotiable development rules and the 9-gate step workflow.
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): System layout, module boundaries, layers, and event bus rules.
- [PROJECT_PLAN.md](docs/PROJECT_PLAN.md): Technical stack, data model, and environment setup.
- [PROJECT_PHASES.md](docs/PROJECT_PHASES.md): Full roadmap from Phase 0 to Phase 10.

## Development Scripts

- `npm run build`: Compile TypeScript into `dist/`.
- `npm run typecheck`: Type check without emitting files (`tsc --noEmit`).
- `npm run lint`: Run ESLint checks across the codebase.
- `npm run format`: Format files with Prettier.
- `npm run test:unit`: Run all unit tests with Vitest.
- `npm run test:integration`: Run all integration test suites against local test database.

## Environment Configuration

Copy `.env.example` to `.env` and configure required variables:
- **Databases**: `DATABASE_URL` (PostgreSQL 16), `REDIS_URL` (Redis 7)
- **Auth**: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
- **Cloudinary (Phase 2 Branding & Uploads)**:
  - `CLOUDINARY_CLOUD_NAME`: Cloudinary account cloud name
  - `CLOUDINARY_API_KEY`: Cloudinary API key
  - `CLOUDINARY_API_SECRET`: Cloudinary API secret key
- **Google Wallet (Phase 5)**:
  - `GOOGLE_WALLET_ISSUER_ID`: Google Pay & Wallet Console Issuer ID (e.g. `3388000000023247971`)
  - `GOOGLE_WALLET_SA_EMAIL`: GCP Service Account email with Wallet API enabled
  - `GOOGLE_WALLET_PRIVATE_KEY`: RSA private key for the service account (in PEM format)
  - `GOOGLE_WALLET_CLASS_PREFIX`: Class prefix identifier (e.g. `tany_dev`)
  - `GOOGLE_WALLET_CALLBACK_SECRET`: Optional HMAC shared secret for webhook callback verification
- **Email & Messaging**: `RESEND_API_KEY`, `EMAIL_FROM`, `MESSAGING_PROVIDER`

## Google Wallet Setup Guide (Phase 5)

1. **Google Cloud Console**:
   - Create a Google Cloud Project (e.g. `casheye-496417`).
   - Enable the **Google Wallet API** (`walletobjects.googleapis.com`).
   - Create a Service Account (e.g. `tany-wallet-eg@...`) and create an RSA JSON private key.
2. **Google Pay & Wallet Console**:
   - Register an Issuer Account and note the **Issuer ID** (`GOOGLE_WALLET_ISSUER_ID`).
   - Under **Users / API Access**, invite the Service Account email with Developer or Admin access.
   - Newly created issuer accounts operate in **Demo Mode** until Google approves production publishing. In demo mode, only whitelisted test Google accounts can save the passes.
3. **Pass Architecture**:
   - Each loyalty program generates a unique Google Wallet Class (`${issuerId}.${classPrefix}_${programId}`).
   - Each customer card generates a Google Wallet Object (`${issuerId}.${classPrefix}_${cardId}`).
   - Stamping, redemption, and void operations enqueue background updates (`WalletQueue`) with exponential backoff and retry limits, completely decoupled from Postgres stamping transactions.
   - If Google Wallet APIs are offline or unreachable, stamping and web cards function with 100% availability.

## Interactive Documentation

- **Swagger UI**: `http://localhost:4000/docs`
- **OpenAPI 3.0 Spec**: `http://localhost:4000/openapi.json`

## Prerequisites

- Node.js 20+
- Docker & Docker Compose
