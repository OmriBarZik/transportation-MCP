---
paths:
  - "**/test/**/*.ts"
  - "**/*.test.ts"
---

# Tests

1. **Tests run on `bun:test`** (`bun test`). Import `test`, `expect`, `beforeAll`, `afterAll` from
   `"bun:test"`. Do not use `node:test` or `node:assert`. _(lint: `no-restricted-imports`)_
2. **No `describe`.** Write flat, top-level `test()` calls. Nested blocks re-indent every line inside them, so two
   people adding tests to the same block conflict; flat tests keep each test a self-contained hunk.
   _(lint: `no-restricted-imports` bans importing `describe`)_
3. **Prefix each test name with the unit under test** so output still groups naturally:
   `test("GtfsStatic searches by proximity", …)`, `test("relay rejects anything that is not GET /stops/<digits>", …)`.
4. Shared setup goes in module-level helpers (`makeGtfs()`) or `beforeAll`/`afterAll`, not in a wrapping block.
5. **No network in unit tests.** Use fixtures in `test/fixtures/` and local `Bun.serve({ port: 0 })` servers for
   HTTP. Live checks belong in `servers/mcp-server/scripts/smoke.ts`.
6. For rejected promises, await the rejection and assert on it (see `rejectionOf` in `service.test.ts`).
7. The code style rules in `code-style.md` apply to tests too (braces, no one-letter names, `import type`).
8. Never skip, disable or delete a test to make CI green.
