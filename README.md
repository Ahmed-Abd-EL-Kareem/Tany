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
- `npm test`: Run unit tests with Vitest.

## Prerequisites

- Node.js 20+
- Docker & Docker Compose
