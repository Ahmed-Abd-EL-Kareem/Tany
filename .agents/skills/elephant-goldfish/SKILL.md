---
name: elephant-goldfish
description: Plans every project step before code. Combines long-term architectural memory (Elephant - boundaries, tenant isolation, zero regressions) with sharp critical stress-testing (Goldfish - finding blind spots, edge cases, security flaws) to generate an actionable step implementation plan.
---

# Elephant-Goldfish Step Planning Skill

The Elephant-Goldfish Method (EGM) governs step planning for Tany:
- **The Elephant**: Retains the complete architectural picture (`ARCHITECTURE.md`), non-negotiable multi-tenancy rules (`PROJECT_RULES.md`), zero regressions across phases, and module boundaries.
- **The Goldfish**: Examines the specific step with fresh, skeptical eyes — stress-testing assumptions, spotting security pitfalls, edge cases, race conditions, and tenant leaks.

## Planning Protocol

When invoked for a step (e.g. `Step 0.1`):
1. **Read Core Context**:
   - `PROJECT_RULES.md`
   - `ARCHITECTURE.md`
   - `PROJECT_PLAN.md`
   - The relevant phase file (`docs/phases/phase-N.md` or `docs/phase-N.md`).
2. **Stress-Test Requirements**:
   - Are any cross-module boundaries violated?
   - Is `business_id` scoping strictly enforced?
   - Are all third-party dependencies completely free?
   - Are validation rules and error scenarios exhaustive?
   - What edge cases could break concurrency or idempotency?
   - Are any environment variables in `.env` required for this step or its tests empty or missing? (If so, flag them immediately to alert the owner to enter them before starting implementation to ensure complete and realistic testing).
3. **Produce the Standard Implementation Plan**:
   Follow this exact structure:
   ```markdown
   ### Plan: Step X.Y - <Title>

   **1. Goal:**
   [Clear statement of what this step accomplishes]

   **2. Files to create/change:**
   [Explicit list of paths]

   **3. Dependencies to add (why, and confirm free):**
   [List packages with verification that they are open-source / free tier]

   **4. Environment variables (.env check):**
   [List required env vars for this step and its tests; verify if populated in .env. If any are empty or missing, explicitly alert the owner to enter them before starting implementation to ensure complete and realistic testing.]

   **5. DB changes (migration):**
   [Tables, indexes, constraints, or 'None']

   **6. Routes added/changed:**
   [Method, path, auth level, purpose]

   **7. Validation + error cases:**
   [Zod schemas, input boundary checks, HTTP status codes, error details]

   **8. Security / tenant-isolation considerations:**
   [Tenant scoping via AsyncLocalStorage, role guards, branch scope, secrets handling]

   **9. Unit tests to write:**
   [List test cases: happy path, validation errors, permission errors, edge cases]

   **10. Risks / open questions:**
   [Potential pitfalls, concurrency risks, external limits]

   **11. Out of scope:**
   [What is intentionally deferred to later steps or phases]
   ```
4. **STOP AND WAIT FOR APPROVAL (NON-NEGOTIABLE)**:
   - Output the plan only.
   - Do NOT write implementation code.
   - Do NOT modify codebase files.
   - Do NOT run package installation commands.
   - Prompt the owner: *"Please review this plan. Upon your approval, implementation will begin."*
