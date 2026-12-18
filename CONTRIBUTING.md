# Contributing

## Toolchain

- Node.js **26 LTS** (see `.nvmrc`). Node runs the TypeScript sources directly
  (type stripping), so there is no build step and no `typescript` dependency.
- **pnpm** (version pinned in `package.json` → `packageManager`). npm and yarn
  lockfiles are not accepted.
- **oxlint** for linting and type checking (`--type-aware --type-check`, powered by
  `oxlint-tsgolint`; any warning fails CI) and **oxfmt** for formatting (TS, JSON,
  YAML and Markdown).

```bash
pnpm install
pnpm check   # lint + format check + tests
pnpm format  # rewrite files in place
```

## Code rules

Enforced by `.oxlintrc.json` where a rule exists; reviewers check the rest.

1. **Always use braces.** `if (condition) { … }`, never `if (condition) doThing()`
   (`curly: all`).
2. **Comments go on functions, not at the top of a file.** Every function,
   method and class gets a JSDoc comment explaining what it does and why.
3. **No single-character names**, including function parameters and callback
   arguments: `(stop) => …`, not `(s) => …` (`id-length`).
4. **`type`, never `interface`** (`typescript/consistent-type-definitions`).
5. **Types live next to the code, in their own file:** `foo.ts` holds code,
   `foo.types.ts` holds its types. Type-only imports use `import type`.
6. **`async`/`await` only**, no `.then()` / `.catch()` / `.finally()` chains, so
   stack traces in the logs stay readable (`promise/prefer-await-to-then`).
7. **Environment variables are read in exactly one place per server:**
   `src/env.ts`, which validates and types them with zod. Nothing else reads
   `process.env`, and there are no CLI arguments.
8. **File-system paths are fixed in code.** The MCP server only writes inside
   `packages/mcp-server/.cache/gtfs`, and only to an allowlist of file names
   (`cacheFilePath`). No env var or tool argument can change a path.
9. **No unchecked casts.** `as SomeType` on `unknown`/`any` is flagged by
   `no-unsafe-type-assertion`: narrow with a type guard instead (e.g.
   `errorMessage(error)` in catch blocks, `parseJson` + a guard for JSON).
10. **Run with the Node.js permission model.** The `start` scripts pass
    `--permission` and grant only what each server needs (see README).
    Neither server may spawn processes.
