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
11. **Configuration is read in exactly one place per server: `src/config.ts`** (`readConfig()`), which
    validates the environment variables with **arktype** and maps them to the typed `Config` the code uses.
    Nothing else reads `process.env`. The only CLI flags are the `--healthcheck` probe's (`--url`,
    `--timeout-ms`) and those of the timetable build process the MCP server starts itself
    (`--build-timetable`, `--gtfs-url`, `--log-level`, `--log-format`), parsed with `parseArgs`.
12. **Validation is arktype, never zod** (not even for MCP: tools and prompts declare arktype schemas through
    `defineTool` / `definePrompt`, and clients get their JSON Schema from `toJsonSchema()`).
13. **Routing is Bun's router** (`Bun.serve({ routes })`, `:param` segments). Do not match paths by hand with
    regexes or `pathname` comparisons; validate the extracted params instead.
14. **File-system paths are fixed in code** (`src/paths.ts`). Never build a path from an env var, a tool argument or
    upstream data; write only to an allowlist of file names (`cacheFilePath`).
15. **Prefer Bun and web-standard APIs** (`Bun.serve`, `fetch`, `Request`/`Response`, `Bun.sleep`) over `node:http`
    and other Node-only modules.
16. Formatting is whatever `bun fmt` produces; do not hand-format.
17. **More than one parameter: take one object.** _(lint)_ A function, method or constructor that needs two or
    more values takes a single destructured object, so every call names what it passes: `pop({ stops, count })`,
    never `pop(stops, count)`. One parameter stays plain: `pop(stops)`. An optional second value counts as a
    second parameter.

    ```ts
    /** Remove the last `count` stops from the list. */
    function pop({ stops, count = 1 }: PopProps): Stop[] { … }

    pop({ stops, count: 2 });
    ```

    Two exceptions: the logger (`logger.info("message", { fields })`, rule 10), and a signature someone else
    defines, such as callbacks passed to built-ins or libraries
    (`(total, stop) => …` in `reduce`, SDK handlers) or methods that implement an outside type.

18. **That object always has a named type,** `<Function>Props`, in the `*.types.ts` file next to the code. Never
    write the type inline, in tests either (`pop.test.types.ts`). _(lint)_

    ```ts
    // pop.types.ts
    export type PopProps = { stops: Stop[]; count?: number };

    // pop.ts
    import type { PopProps } from "./pop.types.ts";

    function pop({ stops, count = 1 }: PopProps): Stop[] { … }
    ```

    A constructor's type is named after its class (`new Cache(…)`: `CacheProps`). Functions that take exactly the
    same object share one type. A value that is a thing of its own (a `Stop`, a `ToolDefinition`) keeps its name.
