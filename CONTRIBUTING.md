# Contributing

## Toolchain

- **[Bun](https://bun.sh) 1.4.5+** (see `.bun-version`) is the only tool you need: it manages the workspace
  (`servers/*`, `packages/*`, `bun.lock`), runs the servers and the tests, and compiles each server into a
  standalone executable (`bun run build`) for deployment. Other lockfiles (npm, pnpm, yarn) are not accepted.
- `bunfig.toml` refuses packages published less than 3 days ago and installs with the isolated linker; no
  dependency install scripts run (`trustedDependencies` is empty). Add a dependency with `bun add <pkg>` inside
  the workspace that uses it.
- **oxlint** for linting and type checking (`--type-aware --type-check`, powered by `oxlint-tsgolint`; any warning
  fails CI) and **oxfmt** for formatting (TS, JSON, YAML and Markdown).

```bash
bun install
bun run check   # lint + type check + format check + tests
bun run build   # compile both servers
bun run format  # rewrite files in place
```

## Rules

The rules live in **`.claude/rules/`**, so Claude Code loads them automatically when it edits matching files, and
humans follow the same files:

- [`.claude/rules/code-style.md`](.claude/rules/code-style.md) – how TypeScript code is written (braces, JSDoc on
  functions, naming, `type` files, async/await, logging, env, paths).
- [`.claude/rules/testing.md`](.claude/rules/testing.md) – how tests are written (`bun:test`, **no `describe`**, flat
  top-level `test()` calls to minimise merge conflicts).

Rules that a linter can check are enforced by `.oxlintrc.json` and fail CI.

## Layout

- `servers/<name>/` – a deployable server: its own `package.json`, `src/`, `test/`, `Dockerfile`, `.env.example`.
- `packages/<name>/` – a shared library used by servers (e.g. `@transit/logger`), referenced as `workspace:*`.
