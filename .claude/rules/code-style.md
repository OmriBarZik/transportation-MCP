---
paths:
  - "**/*.ts"
---

# Code style (TypeScript)

These rules apply to every `.ts` file in `servers/` and `packages/`. Rules marked _(lint)_ are enforced by
`bunfig.toml` (`[lint]`, run by `bun lint`) and fail CI; the others are checked in review. Follow them when writing or changing code.

1. **Always use braces** for `if`/`else`/`for`/`while`, even for one statement: `if (ready) { start(); }`, never
   `if (ready) start();`. _(lint: `curly: all`)_
2. **Comments go on functions, not at the top of a file.** Every function, method and class gets a JSDoc comment
   (`/** … */`) saying what it does and, when not obvious, why. No file-header comments.
3. **No single-character names**, including parameters and callback arguments: `(stop) => stop.code`, not
   `(s) => s.code`; `index`, not `i`. _(lint: `id-length`, min 2)_
4. **`type`, never `interface`.** _(lint: `typescript/consistent-type-definitions`)_
5. **Types live in their own file next to the code:** `foo.ts` holds code, `foo.types.ts` holds its types.
6. **Type-only imports use `import type`.** _(lint: `typescript/consistent-type-imports`)_
7. **`async`/`await` only.** No `.then()` / `.catch()` / `.finally()` chains, so stack traces stay readable.
   _(lint: `promise/prefer-await-to-then`)_ Never leave a promise floating; use `void` only for deliberate
   fire-and-forget. _(lint: `typescript/no-floating-promises`)_
8. **No `any`, no unchecked casts.** `as SomeType` on `unknown`/`any` is flagged; narrow with a type guard instead
   (`errorMessage(error)` in catch blocks, `parseJson` + a guard for JSON). _(lint: `no-explicit-any`,
   `no-unsafe-type-assertion`)_
9. **`===` only.** _(lint: `eqeqeq`)_
10. **No `console.*`** outside `packages/logger`. Log through `@transit/logger` (`logger.info("message", { fields })`)
    with a short constant message and the variable parts in fields. _(lint: `no-console`)_
11. **Environment variables are read in exactly one place per server: `src/env.ts`**, which validates and types
    them with **arktype**. Nothing else reads `process.env`, and servers take no CLI arguments (except the
    `--healthcheck` probe used by Docker). zod is only used for MCP tool input schemas, because the MCP SDK
    requires it.
12. **File-system paths are fixed in code** (`src/paths.ts`). Never build a path from an env var, a tool argument or
    upstream data; write only to an allowlist of file names (`cacheFilePath`).
13. **Prefer Bun and web-standard APIs** (`Bun.serve`, `fetch`, `Request`/`Response`, `Bun.sleep`) over `node:http`
    and other Node-only modules.
14. Formatting is whatever `bun fmt` produces; do not hand-format.
