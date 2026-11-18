# Project rules (always apply)

Before doing any work, read: PROJECT_RULES.md, ARCHITECTURE.md, PROJECT_PLAN.md, and the current phases/phase-N.md.

Non-negotiable:
1. For every step, FIRST plan with the `elephant-goldfish` skill. Do not write code, change files, or install packages until the owner approves the plan.
2. While implementing, use the `typescript-lsp` and `code-simplifier` skills.
3. After implementing, write unit tests, run `npm run lint`, `npm run typecheck`, `npm test`, then use the `code-review` skill on the full diff and fix blocking findings.
4. Update OpenAPI for every route added or changed.
5. Respect module boundaries in ARCHITECTURE.md (no cross-module repository/schema imports).
6. If a required skill is missing, STOP and tell the owner. Never skip or imitate it.
7. After the last step of a phase: full integration tests, regression, Swagger update, then a phase report with the routes added, then WAIT for approval.
8. Everything used must be free. Ask before adding anything paid.
