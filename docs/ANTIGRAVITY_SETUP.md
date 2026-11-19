# ANTIGRAVITY_SETUP.md - Tany

How to set up Google Antigravity with Gemini 3.8 Flash so the rules in `PROJECT_RULES.md` are actually followed.

## 1. Model
- Select **Gemini 3.8 Flash** (`gemini-3.8-flash`) in the Antigravity model selector for this project.
- Planning steps and schema/auth/concurrency/security steps: use a higher thinking level if the UI/CLI offers it. Mechanical edits: lower is fine.
- Quotas and tiers are metered per model; check your own plan.

## 2. Folder layout (repo root)
Antigravity reads workspace customizations from `.agents/` (it still supports the older `.agent/` spelling for skills). Verify against the current Antigravity docs if the UI shows different paths.
```
.agents/
  rules/
    project-rules.md            <- always-on pointer rule (content in section 3)
  skills/
    elephant-goldfish/SKILL.md  <- Google skill (copy from your source)
    typescript-lsp/SKILL.md     <- Claude skill, converted (see section 4)
    code-simplifier/SKILL.md    <- Claude skill, converted
    code-review/SKILL.md        <- Claude skill, converted
  workflows/
    step.md                     <- optional /step workflow (section 5)
```
Global skills (all projects) can live in the global skills folder instead; for this project, workspace skills are recommended so they travel with the repo.

## 3. Always-on rule: `.agents/rules/project-rules.md`
```markdown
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
```

## 4. Getting the skills into Antigravity
| Skill | Source | What to do |
|---|---|---|
| `elephant-goldfish` | Google | Place its folder (with `SKILL.md`) under `.agents/skills/elephant-goldfish/`. |
| `typescript-lsp` | Claude (Anthropic) | In Claude's tooling this is a language-server plugin. Antigravity's editor already provides TypeScript language-server diagnostics, so create a small `SKILL.md` instructing the agent to use LSP diagnostics and `npm run typecheck` until clean, and to use editor rename/refactor instead of find-and-replace. If you have the original plugin files, copy any instruction text from them. |
| `code-simplifier` | Claude (Anthropic) | Copy the original instructions into `.agents/skills/code-simplifier/SKILL.md` with frontmatter (below). |
| `code-review` | Claude (Anthropic) | Same: copy the original instructions into `.agents/skills/code-review/SKILL.md`. |

Antigravity skill format: a folder with `SKILL.md` containing YAML frontmatter (`name`, `description`) and a markdown body. Write the description in third person with keywords so the agent triggers it, for example:
```markdown
---
name: code-review
description: Reviews a completed code change (diff) for correctness, security, tenant isolation, architecture boundary violations, and test coverage, and reports blocking and non-blocking findings.
---
```
Skills are agent-triggered from their descriptions, and you can also mention a skill by name in the prompt to force it. The rule file above names them explicitly for that reason.

Note: I could not retrieve the original Claude skill files for `typescript-lsp`, `code-simplifier`, and `code-review`, so I did not recreate them from memory. Copy the originals you have, or ask me to draft equivalent project-specific versions.

## 5. Optional workflow: `.agents/workflows/step.md` (`/step`)
```markdown
# /step - run one project step

1. Ask which step (for example 1.4). Read phases/phase-N.md for it.
2. Check `.env`: if any required environment variable for this step or its tests is empty or missing, STOP and tell the owner to add the value in `.env` before proceeding.
3. Use the elephant-goldfish skill to write the plan (including the `.env` verification). Output the plan only.
4. STOP and wait for the owner to approve.
5. After approval implement, using typescript-lsp and code-simplifier.
6. Write unit tests, run lint, typecheck, tests.
7. Use code-review on the diff; fix blocking issues; re-run checks.
8. Update OpenAPI, commit, and send the step report.
```

## 6. Daily operating routine
1. Open the repo in Antigravity, pick Gemini 3.8 Flash.
2. Prompt: "Work on step X.Y of phases/phase-X.md. Follow PROJECT_RULES.md. Plan first with elephant-goldfish and wait for my approval."
3. Review the plan; approve or correct it.
4. After implementation, check the step report; run `npm test` yourself.
5. At phase end, read the phase report and the routes list; open `/docs` and confirm Swagger matches.
6. Approve the phase to unlock the next.

## 7. Guardrails against agent drift
- Keep each agent run to one step.
- Do not give the agent shell approval to run destructive commands or edit `.env` unless the approved plan says so.
- Always verify claims by running the checks yourself.
- If the agent writes code before approval, stop it, revert, and restate rule 1.
