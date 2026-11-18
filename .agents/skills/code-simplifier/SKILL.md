---
name: code-simplifier
description: Simplifies and refines code for clarity, consistency, and maintainability while preserving exact functionality. Eliminates unnecessary complexity, nesting, and redundant abstractions without altering behavior.
---

# Code Simplifier Skill

Enhances code clarity, consistency, and maintainability while preserving 100% of the exact functionality. Prioritizes readable, explicit code over overly compact or clever solutions.

## Core Principles

1. **Preserve Functionality**: Never change what the code does — only how it does it. All original features, outputs, edge cases, and behaviors must remain identical.
2. **Apply Standards**:
   - Modern ES modules with clean import structures.
   - Use explicit return type annotations on top-level functions and public methods.
   - Robust error handling using typed application errors without swallowing `try/catch` blocks.
   - Clear module boundaries following `ARCHITECTURE.md`.
3. **Enhance Clarity**:
   - Reduce unnecessary nesting and complexity (flatten early returns / guard clauses).
   - Eliminate redundant abstractions, wrapper functions, and dead code.
   - Avoid nested ternary operators — prefer `switch` statements or `if/else` chains.
   - Choose clarity over brevity — explicit code is better than dense one-liners.
4. **Maintain Balance**:
   - Do not over-simplify into monolithic functions.
   - Keep helpful domain abstractions that make the architecture intuitive.
   - Focus specifically on recently modified or active code sections.
