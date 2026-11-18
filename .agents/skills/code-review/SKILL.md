---
name: code-review
description: Reviews a completed code change (diff) for correctness, security, tenant isolation, architecture boundary violations, and test coverage, and reports blocking and non-blocking findings.
---

# Code Review Skill

Conducts high-signal, rigorous code reviews for diffs, commits, and pull requests before closing any step.

## High-Signal Review Criteria

### Blocking Findings (Must be fixed before closing the step)
1. **Compilation & Type Errors**: Any syntax error, TypeScript diagnostic, or `npm run typecheck` failure.
2. **Architecture Boundary Violations**:
   - Any cross-module repository or internal schema import (violating `ARCHITECTURE.md` section 5).
   - Business logic leaking into controllers or routes.
   - Modules importing internals instead of `index.ts`.
3. **Tenant Isolation & Security Deficiencies**:
   - Missing `business_id` scoping in queries on tenant tables.
   - Missing role or branch authorization checks in services/guards.
   - Exposing sequential internal database IDs or leaking passwords/tokens/secrets.
   - Missing Zod boundary validation or missing idempotency protection on stamp routes.
4. **Definite Logic Bugs & Data Inconsistencies**:
   - Concurrency race conditions, incorrect mathematical calculations, off-by-one errors.
   - Non-atomic updates across tables that should be in a single database transaction.
5. **Missing Tests & Docs**:
   - Step lacking unit tests covering happy path, validation errors, and edge cases.
   - New or modified HTTP routes missing updated OpenAPI/Swagger definitions.

### Non-Blocking Findings
- Minor code readability improvements, non-critical comments, or future refactoring notes.

## Review Output Format
- Categorize findings into **Blocking** and **Non-blocking**.
- Cite exact file paths and line ranges.
- Provide concrete fix recommendations.
