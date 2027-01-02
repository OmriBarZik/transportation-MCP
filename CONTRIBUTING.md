# Contributing

## Toolchain

- **[Bun](https://bun.sh) 1.5.0** (see `.bun-version`). It is
  the only tool you need: it manages the workspace
  (`servers/*`, `packages/*`, `bun.lock`), runs the servers and the tests, and compiles each server into a
  standalone executable (`bun run build`) for deployment. Other lockfiles (npm, pnpm, yarn) are not accepted.
- `bunfig.toml` refuses packages published less than 3 days ago and installs with the isolated linker; no
  dependency install scripts run (`trustedDependencies` is empty). Add a dependency with `bun add <pkg>` inside
  the workspace that uses it.
- **Dependabot** (`.github/dependabot.yml`) opens grouped PRs every Sunday for npm packages, the base images,
  the compose images and the GitHub Actions (SHA pins kept), each release at least 7 days old. Review and merge
  them like any PR. A new `oven/bun` image needs `.bun-version` (and the version named here and in `README.md`)
  raised in the same PR; `deploy/test/versions.test.ts` fails until they match.
- Bun's own tooling does the rest: **`bun check`** type checks (the errors tsc reports), **`bun lint`** lints
  (type-aware, rules in `bunfig.toml` → `[lint]`; any warning fails CI) and **`bun fmt`** formats TS, JSON, YAML
  and Markdown (`[fmt]`).
- **[ShellCheck](https://www.shellcheck.net)** checks every shell script (`bun run lint:shell`) and
  **[shfmt](https://github.com/mvdan/sh)** formats them (`bun run fmt:shell`), because `bun lint` and `bun fmt` can't
  read them: each `.sh` file, and each file whose first line runs `sh` or `bash`, so a new script is included without
  listing it. Any finding, or a script that isn't formatted, fails CI. There is nothing to install: the first run
  downloads the versions pinned in `packages/lint/scripts` (`shellcheck.ts`, `shfmt.ts`) into `.cache/`, the same ones
  on your computer and in CI, and refuses a file whose SHA-256 differs. Dependabot doesn't raise them: to update,
  change the version and the four SHA-256s, which GitHub shows next to the files of the release.
  A `# shellcheck disable=` or `source=` comment says why above it.

```bash
bun install
bun run verify  # bun check + bun lint + ESLint (.astro and .css) + ShellCheck + bun fmt and shfmt --check + bun test
bun lint --fix  # fix what the linter can
bun fmt         # rewrite files in place
bun run fmt:shell # the same for the shell scripts
bun run build   # compile every server
bun run a11y    # check the website with axe (needs Chrome)
bun run test:ui # use the MCP views as a person does, in Chrome (needs Chrome)
bun run storybook # the design system, to look at and try, on http://localhost:6006
bun run pictures  # compare the stories and the views with their approved pictures (needs Chrome, on Linux)
```

## Rules

The rules live in **`.claude/rules/`**, so Claude Code loads them automatically when it edits matching files, and
humans follow the same files:

- [`.claude/rules/code-style.md`](.claude/rules/code-style.md) – how TypeScript code is written (braces, JSDoc on
  functions, naming, `type` files, async/await, logging, env, paths, object parameters).
- [`.claude/rules/testing.md`](.claude/rules/testing.md) – how tests are written (`bun:test`, **no `describe`**, flat
  top-level `test()` calls to minimise merge conflicts).
- [`.claude/rules/performance.md`](.claude/rules/performance.md) – when a function that captures variables costs
  something: one made per row, and one that is kept after the call.
- [`.claude/rules/design-system.md`](.claude/rules/design-system.md) – the five levels of the design system (atom,
  molecule, organism, template, page), what each may be made of and where it lives.
- [`.claude/rules/configuration.md`](.claude/rules/configuration.md) – where variables live: on the production
  server, every one comes from Bitwarden.

Rules that a linter can check are enforced by `bunfig.toml` (`[lint]`) and fail CI. The ones no built-in rule covers
are ours: `packages/lint` is one plugin with all of them. To add one, give it a file there and a line in
`src/index.ts`, and turn it on in `bunfig.toml` as `transit/<rule>`. `bun lint` reads only scripts, so ESLint runs the
same plugin on the rest: `astro.eslint.config.js` for `.astro` files (`bun run lint:astro`) and `css.eslint.config.js` for
stylesheets (`bun run lint:css`). Shell scripts have ShellCheck's own rules (`bun run lint:shell`).

## Layout

- `servers/<name>/` – a deployable server: its own `package.json`, `src/`, `test/`, `Dockerfile`, `.env.example`.
- `packages/<name>/` – a shared library used by servers (e.g. `@transit/logger`), referenced as `workspace:*`.

## The design system

What the website and the MCP views both draw lives in `packages/brand` (tokens, fonts, icons, illustrations, components), and
`packages/storybook` shows it: `bun run storybook`. "Start here" says what each thing means and why, and "How it works"
how it is built. CI compares a picture of every story, in Hebrew
and English, light and dark, phone and wide, with the approved ones in `packages/storybook/pictures/`. It does the same
with the MCP views, drawn from the tool results in `servers/mcp-server/test/fixtures/views`: every board, trip, map and
full screen, against `servers/mcp-server/test/pictures/`. When a look should change, put the new pictures in the same
pull request (`bun run pictures --update` on Linux, or the `pictures` download of the failed check): merging it
approves them. `packages/pictures` takes and compares them, with the Chrome named in its `chrome.json`.

A component is an `.astro` file in a folder of its own, with everything it needs beside it: `src/atoms/Stub/` holds
`Stub.astro`, `stub.css` and `stub.types.ts`. Its level says what it may be made of: an atom holds no other component, a
molecule holds only atoms, and an organism may hold anything. A test checks both. Drawn without data, a component is
blank, with every part in it, and a view's script fills the parts by their `data-part` names
(`src/client/fill.client.js`). `bun run check:astro` checks the types of these files and `bun run lint:astro` lints them.
`bun fmt` skips them. Every component has a page in `packages/storybook`, in a folder of the same name, and a test fails
while one is missing, or lacks a part, a story or a `data-part` name.

The website has the two levels above these: a template is a page's layout (`servers/website/src/templates`), and a page is
a template with real words, one file for each address (`servers/website/src/pages`). Astro draws them before the
website starts, is compiled or is tested (`scripts/build-pages.ts`), into `dist/pages`, and `src/built-pages.ts` puts in what
only the running website knows: the MCP address, and the hash in the address of each file. A new page needs its file
there, a line in `src/pages.ts` and one in `src/built-pages.ts`.

The MCP views are one page, `servers/mcp-server/view/src/pages/transit-view.astro`, with its styles (`view.css`), its
script (`view.client.js`) and that script's words in Hebrew and English (`words.js`) beside it. Astro puts them all inside
one HTML file, `dist/view/transit-view.html`, before the server starts, is compiled or is tested
(`scripts/build-view.ts`): a chat app gets the view as one text, and loads nothing else from us but fonts.

Each screen of the view is a template (`view/src/templates`), and Astro puts it in the page blank, in a `<template>` of its
own. When a tool answers, the script copies the blank, puts in the reader's words and the data, and takes out what isn't
needed: `draw({ id: "stop", data })`. So the script says what goes in each part, and never writes a tag. Only what is on
the map is its own drawing, because that depends on the data and on how wide the chat is.

A page names a width of the window (`@media (--sm)`), and a component asks how wide its place is
(`@container (width >= 36rem)`), both with the five steps in `packages/brand/src/tokens/viewports.css`. Three pictures of
the views are taken on both sides of a step, so CI sees one that moved.

Every colour, gap, type size, weight, line height, font, corner and edge is a token from
`packages/brand/src/tokens/tokens.css`. The linter (`transit/use-tokens`) refuses one written by hand, in a stylesheet, a
component or a script, and names the token to use. `Icon` alone says how large an icon is (`transit/icon-sets-itself`).
An exception says why, in the comment that turns the rule off. An SVG goes in `src/icons`
(24 by 24, one colour) or `src/illustrations`, and `bun run svg` makes it as small as it gets: a test fails until it is.

A new server uses `@transit/logger` for logs and `@transit/metrics` for metrics. For metrics:

1. Add `"@transit/metrics": "workspace:*"` to its dependencies, and `packages/metrics` to its `Dockerfile` next to
   `packages/logger`.
2. Declare the three `GRAFANA_*` variables in its `src/config.ts` (`grafanaTarget({…})`) and list them in
   `deploy/compose.yaml` and `compose.yaml`, as the other servers do.
3. Call `createMetrics({ service, version, target, logger })` with its compose service name, `metrics.start()` at
   startup and `await metrics.stop()` on SIGTERM. Its container's CPU and memory then appear in the dashboard by
   themselves; add your own numbers with `metrics.counter({…})`.
4. Add it to the servers checked in `deploy/test/compose.test.ts`.
