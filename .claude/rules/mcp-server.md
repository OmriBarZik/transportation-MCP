---
paths:
  - "servers/mcp-server/**"
---

# MCP server: HTTP only, never another program

The MCP server is the one container that faces the internet, so it does as little as it can.

1. **It never starts another program.** No `Bun.spawn`, `Bun.spawnSync`, `Bun.$` or `node:child_process`,
   and no starting its own binary again, anywhere in `servers/mcp-server/src/` (the code that goes into the
   binary). _(lint: `no-restricted-properties` and `no-restricted-imports` in `bunfig.toml`)_ Tests and
   `scripts/` may start the server to test it; they are not in the binary.
2. **Work that needs another program, or a lot of disk, goes in a container of its own,** a small server
   that does it and gives the MCP server the result over HTTP. The MCP server only makes HTTP calls to it.
3. Heavy work that is plain TypeScript and must stay in the MCP server (building the timetable index) runs in
   a `Worker`, so its memory all goes back when it ends (`src/sources/timetable-build.ts`).
4. The files it already uses stay where they are: the GTFS cache and the platform database, at the fixed
   paths in `src/paths.ts` (rule 14 in `code-style.md`). Don't add new ones; see 2.
