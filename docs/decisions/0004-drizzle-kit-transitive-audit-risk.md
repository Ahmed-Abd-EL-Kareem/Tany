# Decision Record 0004: Accepted Moderate Audit Risk for Transitive `drizzle-kit` / `esbuild`

**Date:** 2026-12-13  
**Status:** Accepted (Re-evaluate on `better-auth` / `drizzle-kit` Upgrade)  
**Scope:** Production Dependency Hygiene (`npm audit --omit=dev`) & Docker Runtime Image

---

## 1. Context

`npm audit --omit=dev` reports 4 moderate advisories (`GHSA-67mh-4wv8-2f99` on `esbuild <=0.24.2`, dev-server CORS vulnerability) via the following dependency path:

```
tany-api
└── better-auth@1.7.25
    └── drizzle-kit@0.31.11
        └── @esbuild-kit/esm-loader
            └── @esbuild-kit/core-utils
                └── esbuild <=0.24.2
```

Although `drizzle-kit` is declared only under `devDependencies` in `package.json`, `better-auth@1.7.25` declares `drizzle-kit` (as well as `vitest` and `tsx`) in its own package dependencies. Consequently, `npm prune --omit=dev` during the Docker `Dockerfile` build retains `node_modules/drizzle-kit` inside the production runner image.

`npm audit fix --force` proposes downgrading `drizzle-kit` to `0.18.1`, which is a breaking downgrade incompatible with our Drizzle ORM `0.45.x` schema and migrations.

---

## 2. Decision

1. **Accept the 4 moderate advisories temporarily** without running `npm audit fix --force`.
2. **Keep `npm audit --omit=dev --audit-level=high` as the CI gate** (zero high or critical advisories allowed).
3. **Verify pure dev-dependency pruning in CI** (`typescript`, `eslint`, `prettier`, `supertest` must not exist in the production Docker image).

---

## 3. Rationale & Risk Assessment

- **No runtime attack surface:** `GHSA-67mh-4wv8-2f99` affects `esbuild`'s local development HTTP server (`esbuild --serve`). The compiled production server (`node dist/server.js`) never invokes `esbuild`, `drizzle-kit`, or `@esbuild-kit/esm-loader`.
- **Non-breaking fixes remain mandatory:** All non-breaking advisories (such as `minimatch` `GHSA-3924-r96c-gp9w`) are resolved via `npm audit fix`.

---

## 4. Re-evaluation Trigger

Revisit and remove this ADR when either:
- `better-auth` removes `drizzle-kit` from its runtime `dependencies` (or moves it to optional/peer dependencies), or
- `drizzle-kit` releases a stable version upgrading `@esbuild-kit/*` / `esbuild` past `0.24.2` without breaking Drizzle ORM compatibility.
