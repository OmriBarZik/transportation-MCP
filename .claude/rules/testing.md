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
9. **No loops in tests; one case per test.** To check several variations, use `test.each`, with the variation in
   the test's name (`test.each(PAGE_PATHS)("website page %s loads nothing from anywhere else", …)`), so a failure
   names the case and the other cases still run. To check many values from one result, compare them in one
   `expect` on an array (`expect(paths.filter(isBad)).toEqual([])`). Helpers and setup may loop.
   _(lint: `no-restricted-syntax` refuses `for`, `while` and `forEach` inside `test()`, and a loop that makes tests)_
