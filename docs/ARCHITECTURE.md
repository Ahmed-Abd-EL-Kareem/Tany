# ARCHITECTURE.md - Tany (Modular Monolith)

One deployable Node.js/TypeScript API, internally divided into strongly isolated modules. It gets the simplicity of one codebase, one database, and one deploy, while keeping boundaries clean enough to extract a module later if ever needed. No microservices.

## 1. Principles
1. **One process, one database (Postgres), clear module boundaries.**
2. **A module owns its data and its logic.** Other modules use its public API, never its internals.
3. **Dependencies point one way** (see the matrix in section 5). No cycles.
4. **Side effects travel by in-process domain events**, so the core flow (for example stamping) does not depend on slow or optional work (wallet updates, audit, messaging).
5. **Tenant isolation is a platform concern**, enforced centrally and tested in every module.
6. **Same code in dev and prod.** Only `DATABASE_URL` and `REDIS_URL` change.

## 2. System view
```
                 Clients (Next.js: /admin /dashboard /pos  +  public join/card pages)
                                      |
                                  HTTPS / REST
                                      |
+------------------------------ Express app (one process) ------------------------------+
| Global middleware: request-id, helmet, cors, rate-limit(Redis), Better Auth session,   |
|                    tenant context (AsyncLocalStorage), error handler                    |
|                                                                                        |
|  Modules (src/modules/*)                                                               |
|  +------+ +---------+ +--------+ +-------+ +-------+ +---------+ +----------+          |
|  | auth | | business| |branches| | staff | | brand | |programs | |customers |          |
|  +------+ +---------+ +--------+ +-------+ +-------+ +---------+ +----------+          |
|  +-------+ +-------+ +--------+ +---------+ +-------------+ +-------+ +----------+     |
|  | cards | | stamps| | wallet | |analytics| |subscriptions| | admin | |campaigns |     |
|  +-------+ +-------+ +--------+ +---------+ +-------------+ +-------+ +----------+     |
|  +-----------+ +------------+ +-------+ +--------+                                      |
|  | messaging | | compliance | | audit | | public |  (public = thin composition layer)   |
|  +-----------+ +------------+ +-------+ +--------+                                      |
|                                                                                        |
|  In-process event bus   |   Job runner (BullMQ / node-cron)                            |
+----------------------------------------------------------------------------------------+
        |                         |                          |                    |
   Postgres (Neon in prod)   Redis (Upstash in prod)   Google Wallet API     Cloudinary / Brevo
```

## 3. Layers inside every module
```
routes.ts      -> HTTP paths, middleware (auth, roles), Zod schema + OpenAPI registration
controller.ts  -> parse validated input, call the service, shape the HTTP response. No business logic.
service.ts     -> business rules, permissions beyond roles, orchestration, emits events
repository.ts  -> the ONLY place that runs SQL/Drizzle for this module's tables
schemas.ts     -> Zod schemas (request/response) + OpenAPI metadata
events.ts      -> event names and payload types this module emits
index.ts       -> the module's PUBLIC API (what other modules may import)
*.test.ts      -> unit tests
```
Rules:
- Controllers never touch repositories. Repositories never contain business rules.
- Services return domain data/DTOs, not Express objects.
- Only `index.ts` is importable from other modules.

## 4. Folder layout
```
src/
  app.ts  server.ts
  config/            env.ts (Zod), logger.ts
  db/                client.ts, schema/ (one file per module), migrations/, seed.ts
  platform/          (shared kernel - no business logic)
    tenant-context.ts   AsyncLocalStorage: { userId, businessId, role, branchIds }
    events.ts           typed in-process event bus
    errors.ts           AppError + error codes
    pagination.ts, redis.ts, openapi.ts, clock.ts, ids.ts
  middleware/        request-id, auth, tenant, roles, rate-limit, error-handler
  modules/
    auth/ business/ branches/ staff/ brand/ programs/ customers/ cards/
    stamps/ wallet/ analytics/ subscriptions/ admin/ campaigns/
    messaging/ compliance/ audit/ public/
  jobs/              job definitions + worker bootstrap
tests/
  unit/  integration/  helpers/
```

## 5. Module map and allowed dependencies
| Module | Owns (tables) | Responsibility | May depend on |
|---|---|---|---|
| auth | Better Auth tables | Sign-in, sessions, org membership, superadmin seed | platform |
| business | businesses | Shop profile, status (active/suspended), slug | auth, audit |
| branches | branches | Branch CRUD | business, subscriptions (limits), audit |
| staff | staff_profiles | Staff roles, branch assignment, stamp limits | auth, business, branches, subscriptions, audit |
| brand | business_brand | Brand validation, theme tokens, uploads | business, audit |
| programs | programs | Loyalty programs, QR, lifecycle | business, subscriptions, brand |
| customers | customers | Customer records, consent, export | business, audit |
| cards | cards | Card issuance, tokens, lookup | programs, customers |
| stamps | transactions | Stamp, redeem, void engine | cards, programs, staff, branches, audit |
| wallet | wallet object ids | Google (later Apple) wallet sync | cards, programs, brand |
| analytics | none (read-only queries) | KPIs and reports | reads via its own read-only queries; business, branches |
| subscriptions | plans, subscriptions | Plans, limits, manual activation, expiry | business |
| admin | none | Super admin operations (composes other modules) | business, subscriptions, audit, staff |
| campaigns | campaigns, campaign_sends | Segments and sends | customers, messaging, wallet, subscriptions |
| messaging | message_logs | Provider interface + providers | platform |
| compliance | privacy_requests, consent_history | Export, deletion, retention | customers, cards, audit |
| audit | audit_logs | Append-only audit trail | platform |
| public | none | Public join/card/brand endpoints (composition only) | programs, customers, cards, brand, wallet |

Dependency rules:
- Arrows only follow the "May depend on" column. Anything else is a violation.
- `audit`, `messaging`, and `platform` are leaf modules (nothing business-related below them).
- `analytics` is the one documented exception allowed to read across tables, through its own read-only query files, never writing.
- No cycles. If two modules need each other, extract the shared piece or use an event.

## 6. Communication between modules
| Need | Mechanism |
|---|---|
| Ask for data or an action now | Call the other module's `index.ts` public function (for example `cards.getByToken()`) |
| React to something that happened | Emit a domain event; subscribers handle it |
| Heavy or retryable work | Event handler enqueues a job (BullMQ or cron fallback) |
| Atomic multi-module change | Pass a transaction handle (`tx`) through public APIs; do not open nested transactions |

Domain events (initial list):
| Event | Emitted by | Subscribers |
|---|---|---|
| `business.registered` | business | audit, subscriptions (assign trial plan) |
| `business.suspended` / `.reactivated` | business | auth (revoke sessions) |
| `brand.updated` | brand | wallet (update class styling) |
| `card.created` | cards | wallet (prepare object), audit |
| `card.stamped` | stamps | wallet (update object), audit, analytics cache invalidation |
| `card.redeemed` | stamps | wallet, audit |
| `stamp.voided` | stamps | wallet, audit |
| `customer.consent_changed` | customers | audit, campaigns |
| `customer.deleted` | compliance | cards, wallet, audit |
| `subscription.changed` / `.expired` | subscriptions | business, audit |

Events are fire-and-forget inside the process; handlers must not break the request. Anything that must not be lost goes through a persisted job.

## 7. Cross-cutting concerns
- **Tenant context:** middleware resolves the user's active business and stores it in `AsyncLocalStorage`. Repositories read the tenant from it and add `business_id` to every query. A repository method that forgets this is a bug caught by the mandatory cross-tenant integration tests.
- **Authorization:** role guards in routes (`requireRole('owner','manager')`) + service-level checks (branch scope, stamp limits).
- **Validation:** Zod at the route; services assume valid input shape but still enforce business rules.
- **Errors:** services throw `AppError(code, status, message)`; one error handler formats `{ error: { code, message, details } }`.
- **Logging:** pino, request id from middleware, no personal data.
- **Rate limiting:** Redis-backed, per route group.
- **Config:** Zod-validated env, injected, never read from `process.env` outside `config/`.
- **OpenAPI:** each module registers its routes/schemas into a shared registry; the spec is assembled at startup.

## 8. Request lifecycle (stamp example)
```
POST /api/v1/stamps
 -> request-id -> helmet/cors -> rate-limit -> Better Auth session -> tenant context
 -> requireRole(employee|manager|owner) -> Zod validate body
 -> stamps.controller -> stamps.service
      - cards.getByToken()            (cards public API, tenant-scoped)
      - staff.assertCanStampAt(branch) (limits, branch scope)
      - cooldown check (Redis), idempotency check
      - stamps.repository: atomic UPDATE + INSERT transaction (one DB tx)
      - emit card.stamped
 -> 201 { data: { card, transaction } }
 -> async: wallet handler enqueues pass update, audit handler writes log
```

## 9. Database ownership
- One Drizzle schema file per module in `src/db/schema/`. Migrations are global and ordered.
- Foreign keys across modules are allowed at the database level (referential integrity), but code access goes through the owning module.
- Every tenant table has `business_id` + an index starting with it. Optional later hardening: Postgres Row Level Security as a second line of defense.

## 10. Enforcing the architecture
- ESLint `no-restricted-imports` / `import/no-restricted-paths` (or `dependency-cruiser`) configured from the dependency table in section 5. CI fails on violations.
- Each module's `index.ts` is the only export surface; deep imports are blocked.
- Code review (`code-review` skill) checks boundary violations on every step.
- Cross-tenant and role integration tests per phase.

## 11. Testing by layer
| Layer | Test type |
|---|---|
| service | unit tests (repository and other modules' APIs mocked) |
| repository | covered by integration tests against real Postgres |
| route + middleware | integration tests (Supertest) |
| events/jobs | unit for handlers, integration for end-to-end flows |

## 12. Evolution path
- Need to scale a hot path (stamping, public join)? Run more instances of the same app behind the host's load balancer; state is in Postgres/Redis only.
- Need to isolate a module (for example messaging)? Its `index.ts` interface and events already define the seam; move the implementation behind HTTP or a queue without changing callers.
- Keep Postgres as the single source of truth; do not introduce a second database without a recorded decision.

## 13. Anti-patterns (rejected in review)
- Importing another module's repository or schema file.
- Business logic in controllers or routes.
- Writing queries without the tenant scope.
- Wallet, cache, or Redis holding authoritative state.
- Calling external providers (wallet, messaging) inline in the stamp transaction.
- Shared "utils" dumping ground with business rules (belongs in a module).
- Circular module dependencies.
