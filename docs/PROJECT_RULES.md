# PROJECT_RULES.md - Tany

These rules apply to every contributor and every AI session working on this project. Before any work, read: this file, `ARCHITECTURE.md`, `PROJECT_PLAN.md`, and the current `phases/phase-N.md`.

Development environment: **Google Antigravity** with **Gemini 3.8 Flash** (`gemini-3.8-flash`). See `ANTIGRAVITY_SETUP.md`.

## 1. Mandatory skills

| Skill | Source | When it is used |
|---|---|---|
| `elephant-goldfish` | Google | **Planning every step**, before any code (section 2, gate 1) |
| `context7-mcp` | Context7 | **When querying library/framework docs & APIs**: fetch current documentation and official examples |
| `typescript-lsp` | Claude (Anthropic) | **While implementing every step**: TypeScript diagnostics, symbol navigation, safe rename/refactor |
| `code-simplifier` | Claude (Anthropic) | **While implementing every step**: simplify and clean the new code without changing behavior |
| `code-review` | Claude (Anthropic) | **After every step is implemented**: review the full diff before the step can be closed |

Rules about skills:
- All four are required for every step. Skipping one is a rule violation.
- If a skill is not installed or not available in the workspace, **stop and tell the owner**. Do not silently skip it and do not replace it with an imitation.
- Name the skills used in each step report so the owner can verify.
- `typescript-lsp` note: Antigravity is a VS Code-based editor, so TypeScript language-server diagnostics are normally available in the editor. The skill/plugin requirement means: use LSP diagnostics and `npm run typecheck` (`tsc --noEmit`) as the source of truth; zero type errors before a step is done.

## 2. Step workflow (the 9 gates)

For every **step** in a phase file:

1. **PLAN & ENV CHECK** with `elephant-goldfish` (fallback template in section 2.2 only if the owner confirms the skill is unavailable). The plan must name files, DB changes, routes, validations, security considerations, unit tests, risks, and **verify environment variables (`.env`)**. If any environment variable required for the step or its complete tests has an empty or missing value in `.env`, **STOP and alert the owner to enter the value before starting implementation** to ensure complete, realistic testing.
2. **WAIT for approval.** No code is written, no files changed, no packages installed before the owner explicitly approves the plan.
3. **IMPLEMENT** only what the approved plan says. Use `typescript-lsp` throughout (fix every diagnostic) and apply `code-simplifier` to the new code. If scope must change, stop and re-plan.
4. **UNIT TESTS** for the step (Vitest). Happy path, validation errors, permission errors, edge cases.
5. **RUN CHECKS:** `npm run lint`, `npm run typecheck`, `npm test`. All green.
6. **CODE REVIEW** with `code-review` on the complete diff of the step. Fix every blocking finding, then re-run checks. List non-blocking findings in the step report.
7. **OPENAPI:** update the Swagger/OpenAPI definitions for every route added or changed.
8. **COMMIT** with a conventional commit message (`feat(auth): ...`).
9. **STEP REPORT** to the owner (template 2.3). Wait for the owner's go-ahead before the next step if the owner asked for per-step approval; otherwise continue to plan the next step (it still needs its own plan approval).

### 2.1 Phase completion gates
After the last step of a phase:
1. Write and run a **complete integration test suite** for the phase (real Postgres + Redis from Docker, real HTTP through Supertest).
2. Run the **regression**: all unit and integration tests from earlier phases.
3. Update the OpenAPI/Swagger doc so it matches the code exactly (`/docs`, `/openapi.json`).
4. Deliver a **phase report**: brief summary + **routes added** (method, path, auth, purpose) + test results + known gaps (template 2.4).
5. Mark the phase in `PROJECT_PHASES.md` and its `phases/phase-N.md` as done.
6. **Wait for the owner's approval** before starting the next phase.

### 2.2 Fallback plan template (only if `elephant-goldfish` is confirmed unavailable)
```
Step: <phase.step - title>
Goal:
Files to create/change:
Dependencies to add (why, and confirm free):
Environment variables (.env check): required vars listed, verify populated; if empty, prompt owner to add before starting
DB changes (migration):
Routes added/changed:
Validation + error cases:
Security / tenant-isolation considerations:
Unit tests to write:
Risks / open questions:
Out of scope:
```

### 2.3 Step report template
```
Step X.Y - <title>
Skills used: elephant-goldfish (plan), typescript-lsp, code-simplifier, code-review
What changed (3-5 lines):
Files:
Unit tests: N added, all passing
code-review: blocking fixed: N | non-blocking left: N (list)
OpenAPI updated: yes/no
Open questions:
```

### 2.4 Phase report template
```
Phase N - <name>
Summary (3-5 lines):
Routes added/changed: (table: method | path | auth | purpose)
Tests: unit X passing, integration Y passing, regression OK
OpenAPI updated: yes/no (/docs)
Known gaps / decisions needed:
Ready for approval to start Phase N+1?
```

### 2.5 One step at a time, ask don't guess
- Never start the next step before the current one is closed. Never batch steps into one plan unless the owner asks.
- If requirements are ambiguous, or a decision is expensive to undo (schema design, auth model, deleting data), ask the owner.
- **Empty `.env` variables check:** If the next step or its tests need any environment variable (e.g. third-party API keys, secrets, webhooks, provider credentials) that has an empty value in `.env`, STOP and explicitly ask the owner to enter the value in `.env` before starting the step. Never mock or skip required tests when real configuration should be supplied to ensure complete test coverage.

## 3. Rules for working with Gemini 3.8 Flash in Antigravity
- Keep tasks small. One step per conversation/run where possible; start each run by reading the files listed at the top of this document.
- The model may take initiative on long tasks. The approval gate in section 2 overrides any autonomous behavior: **never implement before plan approval**.
- Do not let the agent install dependencies, run destructive commands, change Docker volumes, or touch `.env` without it being part of the approved plan.
- Use a higher thinking level for planning and for schema, auth, concurrency, and security steps; a lower level is fine for mechanical edits.
- Verify the agent's claims by running the checks yourself (`npm test`, `npm run typecheck`). "Tests pass" must come from a real run.
- Antigravity quotas and tiers apply; confirm your current plan and quota limits.

## 4. Free-only rule
- Every service and library must be free (free tier or open source). If something needs payment, stop and ask. Known paid items kept out of the MVP: Apple Developer Program ($99/yr), official WhatsApp messaging, custom domain, Paymob fees.
- Free-tier limits change. Verify current limits before depending on them.

## 5. Architecture rules
Full detail in `ARCHITECTURE.md`. Summary:
- Node.js + TypeScript (`strict: true`), Express, REST only (no GraphQL).
- **Modular monolith.** One folder per module under `src/modules/<name>`. No microservices.
- Layering inside a module: `routes -> controller -> service -> repository`. Only repositories touch the database.
- Modules talk to each other only through the other module's public API (`index.ts`) or in-process domain events. No importing another module's repository, schema internals, or controller.
- Postgres is the single source of truth. Wallet passes, caches, and queues never hold authoritative data.
- Same code for dev and prod. Environment differences only through env vars (`DATABASE_URL`, `REDIS_URL`). Dev: Docker Postgres + Redis. Prod: Neon + Upstash.
- Messaging goes through the `MessagingProvider` interface. Unofficial WhatsApp libraries are dev-only and must be disabled when `NODE_ENV=production`.

## 6. Security and multi-tenancy rules
- Every tenant-owned table has `business_id`. Every query on those tables is scoped by the authenticated user's active business. No exceptions.
- Roles (superadmin, owner, manager, employee) are enforced in backend guards, never only in the UI.
- Employees only act on their assigned branches and within their stamp limits.
- All input is validated with Zod at the route boundary. Reject unknown fields.
- Never log or return passwords, tokens, or secrets. `.env` is git-ignored; `.env.example` is committed with empty values.
- Rate limiting on auth, public join, and stamping routes.
- Stamps: idempotency key required, per-card cooldown, append-only transactions, voids logged, atomic counter updates.
- File uploads: allowlist type and size. Reject SVG or sanitize it.
- Brand colors: validate hex and enforce contrast. No custom CSS from tenants.
- Super admin impersonation always writes an audit log entry.
- Never expose sequential ids publicly. Public card and join URLs use unguessable ids/slugs.

## 7. API rules
- Base path `/api/v1`. Better Auth handles `/api/auth/*`.
- Error format: `{ "error": { "code": "STRING_CODE", "message": "Human readable", "details": {} } }`
- Success format: `{ "data": ..., "meta": { ... } }` (pagination in `meta`).
- Pagination on every list route (`page`, `limit`, max limit enforced).
- Correct HTTP status codes. No stack traces in production responses.
- Every route documented in OpenAPI (summary, auth, request/response schemas, errors), generated from the Zod schemas. Swagger UI at `/docs`, spec at `/openapi.json`.

## 8. Database rules
- Drizzle ORM with committed migration files. Never edit an applied migration; add a new one.
- Foreign keys, unique constraints, and indexes defined in the schema (for example unique `(business_id, phone)` on customers).
- Transactions for multi-row operations. Stamp counters change through atomic SQL updates.
- Each module owns its tables. Other modules do not write to them.
- Seed scripts are idempotent.

## 9. Testing rules
- Vitest + Supertest against Docker Postgres/Redis (separate test database).
- **Unit tests after every step.** Integration suite after every phase, including cross-tenant and role checks.
- Tests are deterministic, independent, and run with one command (`npm test`, `npm run test:integration`).
- Every bug gets a regression test first.
- Targets: 80%+ coverage on services; every route covered by at least one integration test.

## 10. Code quality rules
- ESLint + Prettier clean. No `any` without a comment explaining why.
- Env vars validated at startup with Zod; the app refuses to start on bad config. If `.env` contains empty values required by the next step or its tests, stop and ask the owner to populate them before starting.
- Structured logging (pino) with a request id; no personal data in logs.
- Small functions, clear names, comments explain why not what.
- Conventional commits, one logical change per commit, CI must pass.

## 11. Documentation rules
- After each step: OpenAPI updated.
- After each phase: phase report delivered, status updated in `PROJECT_PHASES.md` and the phase file, README setup verified from a clean clone.
- Keep `PROJECT_IDEA.md`, `PROJECT_PLAN.md`, `ARCHITECTURE.md`, and phase files in sync with decisions. Record major decision changes as short notes in `docs/decisions/`.

## 12. Definition of Done
**Step done:** approved plan followed, required `.env` values verified, `typescript-lsp` clean, `code-simplifier` applied, unit tests pass, lint/typecheck pass, `code-review` findings handled, OpenAPI updated, step report delivered.
**Phase done:** all steps done, integration suite passes, earlier tests still pass, phase report with routes delivered, owner approves.
