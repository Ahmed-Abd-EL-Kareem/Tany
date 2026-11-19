# Project rules (always apply)

Before doing any work, read: PROJECT_RULES.md, ARCHITECTURE.md, PROJECT_PLAN.md, and the current phases/phase-N.md.

Non-negotiable:
1. For every step, FIRST plan with the `elephant-goldfish` skill. Do not write code, change files, or install packages until the owner approves the plan.
2. When querying library/framework docs, APIs, or official examples, use the `context7-mcp` skill to retrieve up-to-date documentation.
3. While implementing, use the `typescript-lsp` and `code-simplifier` skills.
4. After implementing, write unit tests, run `npm run lint`, `npm run typecheck`, `npm test`, then use the `code-review` skill on the full diff and fix blocking findings.
5. Update OpenAPI for every route added or changed.
6. Respect module boundaries in ARCHITECTURE.md (no cross-module repository/schema imports).
7. If a required skill is missing, STOP and tell the owner. Never skip or imitate it.
8. After the last step of a phase: full integration tests, regression, Swagger update, then a phase report with the routes added, then WAIT for approval.
9. Everything used must be free. Ask before adding anything paid.
10. Check `.env` for required values before each step: If the next step or its tests require environment variables (e.g. API keys, provider credentials, secrets) that are currently empty or missing in `.env`, STOP and alert the owner to enter them before starting the step to ensure complete and realistic testing.
