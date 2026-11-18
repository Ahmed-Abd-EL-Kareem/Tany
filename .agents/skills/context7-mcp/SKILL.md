---
name: context7-mcp
description: Fetches current documentation and code examples from Context7 whenever working with libraries, frameworks, APIs, or SDKs (Better Auth, Drizzle, Express, etc.).
---

# Context7 Documentation Skill

When working with libraries, frameworks, or APIs, use Context7 to fetch up-to-date documentation and official examples rather than guessing or relying on stale training data.

## Protocol

1. **Resolve Library ID**:
   - `resolve-library-id` with `libraryName` and query topic.
2. **Select Best Match**:
   - Exact or closest package ID (`/org/project`).
3. **Query Documentation**:
   - `query-docs` with `libraryId` and specific concept.
4. **Apply Verified Patterns**:
   - Write implementation strictly matching verified API contracts and types.
