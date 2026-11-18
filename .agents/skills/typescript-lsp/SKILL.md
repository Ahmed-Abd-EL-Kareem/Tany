---
name: typescript-lsp
description: TypeScript/JavaScript language server integration for code intelligence. Provides go-to-definition, find references, diagnostic checking, and symbol inspection using typescript-language-server and tsc.
---

# TypeScript LSP Skill

Official TypeScript language server integration for Tany.

Provides deep TypeScript and JavaScript language intelligence and ensures type safety:

## Core Responsibilities
- **Diagnostics & Error Checking**: Real-time typechecking, syntax validation, and compiler diagnostics. Use LSP diagnostics and `npm run typecheck` (`tsc --noEmit`) as the source of truth. Zero type errors before any step is done.
- **Go to Definition**: Jump directly to interface, type, class, or function declarations.
- **Find References**: Trace all usages of symbols across the workspace to ensure refactoring does not break existing callers.
- **Safe Rename & Refactor**: Use editor language-server rename or symbol refactor instead of blind string find-and-replace.
- **Strict Typing**: Enforce TypeScript `strict: true`. No `any` without an explicit comment explaining why.
