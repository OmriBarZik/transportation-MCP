# Contributing

## Toolchain

- **[Bun](https://bun.sh) 1.5.0** (see `.bun-version`). It is
  the only tool you need: it manages the workspace
  (`servers/*`, `packages/*`, `bun.lock`), runs the servers and the tests, and compiles each server into a
  standalone executable (`bun run build`) for deployment. Other lockfiles (npm, pnpm, yarn) are not accepted.
- `bunfig.toml` refuses packages published less than 3 days ago and installs with the isolated linker; no
  dependency install scripts run (`trustedDependencies` is empty). Add a dependency with `bun add <pkg>` inside
  the workspace that uses it.
- Bun's own tooling does the rest: **`bun check`** type checks (the errors tsc reports), **`bun lint`** lints
  (type-aware, rules in `bunfig.toml` → `[lint]`; any warning fails CI) and **`bun fmt`** formats TS, JSON, YAML
  and Markdown (`[fmt]`).

```bash
bun install
bun run verify  # bun check + bun lint + bun fmt --check + bun test
bun lint --fix  # fix what the linter can
bun fmt         # rewrite files in place
bun run build   # compile both servers
```

## Rules

The rules live in **`.claude/rules/`**, so Claude Code loads them automatically when it edits matching files, and
humans follow the same files:

- [`.claude/rules/code-style.md`](.claude/rules/code-style.md) – how TypeScript code is written (braces, JSDoc on
  functions, naming, `type` files, async/await, logging, env, paths).
- [`.claude/rules/testing.md`](.claude/rules/testing.md) – how tests are written (`bun:test`, **no `describe`**, flat
  top-level `test()` calls to minimise merge conflicts).
- [`.claude/rules/configuration.md`](.claude/rules/configuration.md) – where variables live: on the production
  server, every one comes from Bitwarden.

Rules that a linter can check are enforced by `bunfig.toml` (`[lint]`) and fail CI.

## Layout

- `servers/<name>/` – a deployable server: its own `package.json`, `src/`, `test/`, `Dockerfile`, `.env.example`.
- `packages/<name>/` – a shared library used by servers (e.g. `@transit/logger`), referenced as `workspace:*`.
