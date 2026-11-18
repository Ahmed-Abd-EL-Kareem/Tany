# PROJECT_PHASES.md - Tany

Roadmap index. Each phase has its own file with steps, unit-test lists, routes, and integration tests.

Status legend: `[ ]` not started, `[~]` in progress, `[x]` done.

| # | Phase | File | Status |
|---|---|---|---|
| 0 | Foundation and tooling | [phases/phase-0.md](phases/phase-0.md) | [ ] |
| 1 | Authentication and tenancy | [phases/phase-1.md](phases/phase-1.md) | [ ] |
| 2 | Business, branches, staff, branding | [phases/phase-2.md](phases/phase-2.md) | [ ] |
| 3 | Programs, customers, cards, public join | [phases/phase-3.md](phases/phase-3.md) | [ ] |
| 4 | Stamps, redemptions, transactions | [phases/phase-4.md](phases/phase-4.md) | [ ] |
| 5 | Google Wallet integration | [phases/phase-5.md](phases/phase-5.md) | [ ] |
| 6 | Analytics | [phases/phase-6.md](phases/phase-6.md) | [ ] |
| 7 | Super admin and subscriptions | [phases/phase-7.md](phases/phase-7.md) | [ ] |
| 8 | Messaging and campaigns | [phases/phase-8.md](phases/phase-8.md) | [ ] |
| 9 | Compliance and hardening | [phases/phase-9.md](phases/phase-9.md) | [ ] |
| 10 | Production deployment | [phases/phase-10.md](phases/phase-10.md) | [ ] |

## Working method (applies to every step and phase)
Per step: **plan with `elephant-goldfish` -> WAIT for owner approval -> implement (`typescript-lsp` + `code-simplifier`) -> unit tests -> checks -> `code-review` -> OpenAPI -> commit -> step report.**
Per phase: **integration suite + regression + Swagger update + phase report (brief + routes added) -> WAIT for owner approval.**
Full details: `PROJECT_RULES.md`. Module boundaries: `ARCHITECTURE.md`.

## Dependency order
```
0 -> 1 -> 2 -> 3 -> 4 -> 5
                  \      \
                   \      -> 6 (analytics needs stamps data)
                    -> 7 (subscriptions need businesses; limits hook earlier phases)
4,5,7 -> 8 -> 9 -> 10
```
Phases 2 to 4 contain "plan limits hooks" that stay permissive until Phase 7 enforces them.

## Later (not in the free MVP)
- Apple Wallet: pass generation, PassKit web service routes (`/apple/v1/...`), certificates. Requires a paid Apple Developer account.
- Automatic subscription billing with Paymob (+ webhook route).
- Official WhatsApp Cloud API production hardening.
- Branch-level branding overrides, subdomains per shop, POS integrations.

## Route summary (all phases)
| Phase | Routes added |
|---|---|
| 0 | `GET /api/v1/health`, `GET /docs`, `GET /openapi.json` |
| 1 | `POST /auth/register-business`, `GET /me`, Better Auth `/api/auth/*` |
| 2 | `/business`, `/branches`, `/staff`, `/brand`, `/brand/logo`, `/public/brand/:slug` |
| 3 | `/programs`, `/programs/:id/qr`, `/public/join/:programSlug`, `/public/cards/:publicId`, `/customers` |
| 4 | `/cards/lookup`, `/stamps`, `/stamps/:txId/void`, `/redemptions`, `/transactions` |
| 5 | `/public/cards/:publicId/google-wallet`, `/google/callback` |
| 6 | `/analytics/*` |
| 7 | `/plans`, `/subscription`, `/admin/*` |
| 8 | `/campaigns/*`, `/public/cards/:publicId/consent` |
| 9 | `/public/cards/:publicId/data-request`, `/privacy/requests` |
| 10 | none (smoke tests) |
