# israel-transit-mcp 🚌🚆

**MCP server for live Israeli public transport data** – real-time arrivals (SIRI), stops, lines, timetables and vehicle positions for every bus, train, light rail and share-taxi line in Israel. It gives LLMs and agents the same official raw data that Moovit, HopOn and Google Maps are built on, so they can plan trips themselves.

> **בעברית:** שרת MCP שחושף למודלים ולאג'נטים את המידע החי של התחבורה הציבורית בישראל: מתי קו מגיע לתחנה, אילו קווים עוברים בתחנה, לו"ז מתוכנן, תחנות של קו ומיקומי רכבים. המידע מגיע מאותם מקורות רשמיים של משרד התחבורה (GTFS + SIRI) שמשמשים את מוביט, הופון ו-Google Maps. השרת לא מחשב את המסלול הטוב ביותר. הוא נותן למודל את המידע כדי לתכנן בעצמו. המחקר על מקורות המידע נמצא ב-[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

Examples of what an agent can now answer:

- "When does line 347 arrive at Azrieli Mall?" → `search_stops` → `get_stop_arrivals {stop_code, line: "347"}`
- "Show me all the lines at this stop and when they arrive" → `get_stop_arrivals {stop_code}`
- "Which train leaves Tel Aviv Center for Jerusalem next?" → `get_stop_arrivals {stop_code: "17038"}`
- "Does line 480 pass through stop X before Y? How long is the ride?" → `search_lines` → `get_line_stops`
- "What's the timetable of line 1 tomorrow?" → `get_line_schedule`
- "What leaves near me in the next 15 minutes?" → `get_nearby_departures {lat, lon}`
- "Where is the 07:42 train, and when does it get to Haifa?" → `get_stop_schedule` (its `line_ref`) → `get_trip`
- "How do I get from the German Colony in Haifa to the Old City of Acre?" → the agent plans the ways with the tools above → `get_route_times {ways}` puts live times on them

## Tools

| Tool                      | What it returns                                                                                                                                                                                                                              | Source                                                                                     |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `search_stops`            | Stops and stations by name (HE/EN), street, city, or lat/lon radius                                                                                                                                                                          | MOT GTFS (local index)                                                                     |
| `get_stop`                | Stop details, nearby stops (e.g. the stop across the street), lines serving it                                                                                                                                                               | GTFS                                                                                       |
| `get_stop_arrivals`       | **Live ETAs** at a stop, grouped by line: minutes, ETA, vehicle id, GPS position, how far to trust each one (`trust`, `data_age_seconds`); filter by line or by `to_stop` (only what goes on there, with the time it gets there)             | **SIRI-SM** (MOT direct or curlbus)                                                        |
| `get_nearby_departures`   | What leaves around a point in the next minutes: each line and direction once, at its nearest stop, with its next live arrivals and `trust`                                                                                                   | Same as arrivals                                                                           |
| `get_stop_schedule`       | Planned departures at a stop for any date/time window; `to_stop` keeps the trips that go on there                                                                                                                                            | GTFS                                                                                       |
| `get_stop_lines`          | All lines at a stop on a date with first/last times and trip count                                                                                                                                                                           | GTFS                                                                                       |
| `search_lines`            | Lines by number / operator / origin-destination text / mode                                                                                                                                                                                  | GTFS (local index)                                                                         |
| `get_line_stops`          | Ordered stops of a line with planned minutes from start                                                                                                                                                                                      | GTFS                                                                                       |
| `get_line_schedule`       | All departure times of a line (at origin or at any stop)                                                                                                                                                                                     | GTFS                                                                                       |
| `get_trip`                | One run of a line, stop by stop: planned time, expected time from the vehicle's delay, which stops it has passed, where it was last seen and how long ago. Named by `line_ref` and its planned time at a stop                                | GTFS + Stride positions                                                                    |
| `get_line_vehicles`       | Where every vehicle of a line is: its run, the stop it was at or last left, how late it was there and how old the position is                                                                                                                | SIRI archive (Stride)                                                                      |
| `get_route_times`         | Live times along 1 to 6 routes that the agent planned, each a list of walks and rides: the next departures, when each gets there, and whether every change still works. It plans and picks nothing                                           | GTFS + Stride positions (SIRI-SM: cancelled runs)                                          |
| `get_service_alerts`      | Current disruptions (detours, closed stops, works). Listed only when the alerts feed is configured                                                                                                                                           | MOT service alerts (GTFS-RT)                                                               |
| `list_operators`          | All operators (Egged, Dan, Israel Railways, …)                                                                                                                                                                                               | GTFS                                                                                       |
| `get_data_sources_status` | Feed freshness and active real-time provider                                                                                                                                                                                                 | –                                                                                          |
| `show_stop_view`          | Shows a stop's live or planned timetable as a view (MCP Apps / Codex), once, after the text answer to a timetable question. A live board updates every 30 s for 15 min; its colours show how sure a time is, and buttons pick a time or line | Same as arrivals / schedule, plus `trips` (the next N departures instead of a time window) |
| `show_line_map`           | Shows a line's stops on a map. Only when the user asks to see it                                                                                                                                                                             | GTFS                                                                                       |
| `show_routes`             | The routes the agent planned, as cards with live times and its pick, once, after the text answer. A tap opens one, part by part                                                                                                              | As `get_route_times`                                                                       |

Tapping a row of the board opens that trip in the view: its stops, where the vehicle was last seen and when it reaches the reader's stop. Tapping a stop there opens that stop's board, and a button shows the line on a map, where every vehicle stands between the stops it is between; tapping one opens its trip. When the agent compared routes, it shows a card for each, its pick first, and a tap opens one: every walk, ride and change, with the trips and stops a tap away. The routes are the agent's own; if a ride is cancelled or a change is missed, the view says what changed beside the pick. In apps that can give a view the whole screen, a live board has a button that turns it into a station sign.

The view refreshes and redraws itself through `refresh_stop_board`, `refresh_trip`, `refresh_line_map` and `refresh_routes`, tools only the view may call (MCP Apps visibility `app`), so hosts don't offer them to the model. Each asks for what is on screen only.

Also provided: resource `israel-transit://data-sources` (what the data is and where it comes from), prompts `when-is-my-bus` and `plan-trip`, and an agent skill, [`skills/israel-transit/SKILL.md`](skills/israel-transit/SKILL.md), that teaches assistants to use the tools.

All times are Israel local time (`Asia/Jerusalem`), returned both as `HH:MM` and ISO 8601 with offset.

## Data sources (short version)

|                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Static**          | MOT GTFS, `gtfs.mot.gov.il` (nightly). `agency`, `routes`, `stops`, `translations` (~2.5MB of the 140MB zip) are fetched with HTTP Range requests and cached on disk. The timetable (`calendar`, `trips`, `stop_times`) is streamed once per feed into an on-disk index (a few hundred MB): planned times for every date the feed covers, about two months ahead.                                                                                                                                                                                                             |
| **Real-time**       | MOT **SIRI-SM**. Used directly if you have a MOT key (`MOT_SIRI_API_KEY`). Otherwise the server uses [curlbus.app](https://curlbus.app), a public open-source proxy of the same feed, through the curlbus-relay server. When neither answers, ETAs are estimated from Open Bus Stride's recorded vehicle positions (usually 2-5 minutes old, up to 10 when Stride is slow) plus the planned travel time from there, and marked `estimated`; when Stride is further behind than that, the planned timetable times are listed, marked `planned`, with `planned_fallback: true`. |
| **Vehicle history** | [Open Bus Stride](https://open-bus-stride-api.hasadna.org.il/docs) by Hasadna, a public database of all GTFS and SIRI data (its timetables cover only past days, so they are not used).                                                                                                                                                                                                                                                                                                                                                                                       |

Full research (Hebrew): [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Architecture

This repo is a **Bun workspace** with three independent servers (`servers/`), each its own process, and shared
libraries (`packages/`):

```
┌──────────────┐  HTTP (/mcp)   ┌──────────────────────┐  HTTP (loopback)  ┌────────────────┐  HTTPS  ┌──────────────┐
│  MCP client  │ ─────────────▶ │ servers/mcp-server   │ ────────────────▶ │ servers/       │ ──────▶ │ curlbus.app  │
│ (Claude, …)  │                │  (israel-transit-mcp)│                   │ curlbus-relay  │         └──────────────┘
└──────────────┘                └──────────┬───────────┘                   └────────────────┘
                                           │ HTTPS: MOT GTFS, MOT SIRI (optional key), Open Bus Stride
```

- **`servers/mcp-server`** – the MCP server (tools, prompts, resource), served over **Streamable HTTP** at `/mcp`.
  It never talks to curlbus directly.
- **`servers/curlbus-relay`** – a tiny HTTP server whose only job is to fetch live arrivals from curlbus
  (`GET /stops/<stop_code>`, `GET /internal/health`). It validates the stop code, caches each stop for a few seconds
  and de-duplicates concurrent requests, so every MCP server instance shares one upstream connection and cache.
- **`servers/website`** – the public website, in Hebrew (`/`) and English (`/en`): what the MCP server does and how
  to add it. Finished HTML that [Astro](https://astro.build) draws when the website is built, and that works without
  JavaScript, checked for WCAG 2.2 AA in CI (`bun run a11y`). A Bun server sends it. See
  [Website privacy](#website-privacy).
- **`packages/brand`** (`@transit/brand`) – the look the website and the MCP server's views share: tokens (colours,
  type sizes, spacing, edges), fonts, icons, illustrations, and Astro components in the
  levels of [Atomic Design](https://atomicdesign.bradfrost.com): atoms, molecules and organisms. The website and
  the views are both made of them: Astro draws the website finished, and gives the views blank screens that a small
  script fills with live data.
- **`packages/storybook`** – that design system, to look at and try (`bun run storybook`), with its docs and an
  approved picture of every story. Not part of any server: once merged, a
  change to it goes online by itself on [GitHub Pages](https://omribarzik.github.io/transportation-MCP/).
- **`packages/pictures`** (`@transit/pictures`) – takes a picture of a page in Chrome and compares it with the
  approved one. It keeps the look of the stories above and of the MCP server's views (`bun run pictures`).
- **`packages/logger`** (`@transit/logger`) – the shared logger: levels (`debug` < `info` < `warn` < `error`),
  `json` or `pretty` lines on the console, scoped child loggers (`israel-transit:gtfs`) and structured fields.
  With the `GRAFANA_*` variables set it also sends info, warning and error lines to Grafana Cloud's Loki
  (OTLP logs, gzipped batches, bounded buffer); fields that could hold a visitor's details or a secret are removed
  first, and debug lines never leave the server.
- **`packages/internal`** (`@transit/internal`) – keeps every server's `/internal/*` routes (the health checks)
  private: a request that came through Cloudflare gets a plain 404, is counted in `internal_blocked_total` and
  logged as a warning with its path and Cloudflare ray id only. Its `secure()` wrapper gives every answer of the
  website and the MCP server `Strict-Transport-Security: max-age=31536000` (this host only: no `includeSubDomains`,
  no `preload`), set in code rather than for the whole Cloudflare zone.
- **`packages/metrics`** (`@transit/metrics`) – the shared metrics: a server's own counters, plus the CPU,
  memory and network traffic of the container it runs in, sent once a minute straight to Grafana Cloud (OTLP over HTTPS; no extra
  container, no open port). The MCP server counts tool calls **by tool name only**: never who called, or with what
  arguments. Every call to an outside service (curlbus, the relay, Stride, MOT GTFS, SIRI and alerts, the
  backup bucket) is counted in `upstream_calls_total`, by service, endpoint template (`/stops/:code`, never a
  URL with ids), outcome (`ok`, `http_error`, `timeout`, `network_error`) and status, with the time to the answer
  in `upstream_duration_seconds_total`. A service that refuses us (403, 429) rests 5 minutes, doubling up to an hour or as long as its `Retry-After` asks; one that fails 3 times in a row (5xx, timeout, no answer) rests 1 minute, and twice as long, up to 15, each time the first call after a rest fails. Calls held back while it rests are counted as `outcome="resting"`, and each rest logs one warning. Off until its three `GRAFANA_*` variables are set.
- **`packages/lint`** (`@transit/lint`) – the project's own lint rules, as one plugin that `bun lint` loads, and the
  tools that check and format the shell scripts (ShellCheck and shfmt, pinned). Not part of any server.

### Runtime and security model

Both servers run on **[Bun](https://bun.sh)**. For deployment each one is compiled to machine code with
`bun compile --trim` (Bun 1.5's ahead-of-time compiler, still marked experimental) into a single self-contained
executable, and the Docker image contains only that file. The MCP server's build options are a config in
`servers/mcp-server/scripts/build.ts` (Bun's JS build API). Before that, Astro draws the page of its views, which the executable embeds:

- **No source, no `node_modules`, no package manager** in the image: the dependency tree is frozen into the binary at
  build time, so nothing can be swapped or patched at runtime.
- **No interpreter, no JIT, no `bun` CLI** in the binary: `--trim` leaves out every Bun and Node.js API the server
  never calls, and `--disallow-code-generation-from-strings` makes `eval` / `new Function` throw, so the executable
  cannot run code that was not compiled into it.
- **Distroless, non-root** base (`gcr.io/distroless/base-nossl-debian12:nonroot`: glibc only): no shell, no `curl`/`wget`. The
  container health check runs the binary itself (`--healthcheck`, configured by `--url` / `--timeout-ms` flags).
- **Read-only** container filesystem with all Linux capabilities dropped (`compose.yaml`); everything at runtime,
  binary included (mode `555`), belongs to `nonroot`. The MCP server's only writable path is its GTFS cache volume; the relay writes nothing.
- **In-memory caching** (the `lru-cache` package, pinned): every cache has an expiry and a size bound, and
  concurrent requests for the same key share one upstream call. Live arrivals: `REALTIME_CACHE_SECONDS` (20 s).
  For estimated arrivals, `get_trip` and `get_line_vehicles`, the newest position of each
  trip on the lines asked about lately is kept (30 minutes back, 2,000 lines; only the last 10 minutes are used for estimates) and read again in the
  background once a minute, one call at a time, for 15 minutes after the last ask; a request waits at most 2.5 s for newer positions
  when it has older ones, and arrivals are always worked out again against the current time (Stride's line ids:
  6 hours, then refreshed in the background). When Stride
  answers for only some of a stop's lines, those keep their estimates and the others are at their planned times. Stop searches, line lookups and planned schedules: until the GTFS feed or
  the timetable index changes (both are part of the key), 6 hours at most, 8 MB per cache. A stop's timetable
  calls: until the index is rebuilt, 32 MB in all. No Redis: there is one server process, so an external cache
  would add memory and a service to secure without sharing anything.
- **Fixed paths:** the GTFS cache path is fixed in code (`src/paths.ts`, next to the binary when compiled) and only
  an allowlist of file names can be read or written there; no environment variable or tool argument can change it.

Bun has no equivalent of Node's `--permission` flags, so isolation comes from the container (read-only rootfs,
distroless, non-root, dropped capabilities) instead of the runtime.

## Install & run

Requires only **[Bun](https://bun.sh) 1.5.0** (`.bun-version`). Bun
installs the workspace, runs the TypeScript sources directly, type checks, lints, formats, runs the tests, and `bun run build` compiles the deployable binaries. `bunfig.toml` refuses
packages published less than 3 days ago, and no dependency install scripts run (`trustedDependencies: []`).

```bash
git clone https://github.com/OmriBarZik/transportation-MCP.git
cd transportation-MCP
bun install
bun run start      # every server: relay on :3001, MCP on http://127.0.0.1:3000/mcp, website on http://127.0.0.1:3002
```

Or start each server separately, or build the binaries:

```bash
bun --filter curlbus-relay start
bun --filter israel-transit-mcp start
bun run build      # servers/*/dist/<server>: standalone executables
```

### Connect Claude Code (always over HTTP)

The MCP server speaks **Streamable HTTP only** (there is no stdio mode). Start it (`bun run start` or
`docker compose up -d`), then add it to Claude Code:

```bash
claude mcp add --transport http israel-transit http://127.0.0.1:3000/mcp
```

or commit it for the whole team in `.mcp.json`:

```json
{
  "mcpServers": {
    "israel-transit": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp"
    }
  }
}
```

Other clients (Claude Desktop, Grok Build (formerly Cursor), …) connect the same way: use the URL `http://<host>:3000/mcp`.

### Docker (every server)

```bash
docker compose up -d        # MCP endpoint: http://127.0.0.1:3000/mcp
```

To set variables, copy `.env.example` to `.env` in the repository root, or set them in your shell. Every variable
under [Configuration](#configuration-environment-variables-only) can be set, except the addresses and
`LOG_FORMAT`, which the images fix. Bitwarden is only for the production server.

`compose.yaml` runs the images read-only, with all Linux capabilities dropped; the relay is only reachable from
the MCP server's network. Published images: `ghcr.io/omribarzik/transportation-mcp/mcp-server` and
`ghcr.io/omribarzik/transportation-mcp/curlbus-relay`.

### Production server

[DEPLOY.md](DEPLOY.md) sets up a server (Docker, firewall, SSH hardening, boot service) with
`deploy/bootstrap.sh`; after that, every merge to `main` is deployed automatically by the CD workflow.

## Configuration (environment variables only)

All configuration is via environment variables, validated at startup by each server's `src/config.ts`
([arktype](https://arktype.io)). An invalid value stops the server with a message listing every bad variable. Bun
also loads a `.env` file from the server's directory if present (see `.env.example`). On the production
server, every variable comes from Bitwarden Secrets Manager ([DEPLOY.md](DEPLOY.md), step 4).

**mcp-server**

| Variable                                                   | Default                                                             | Description                                                                                                                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `HOST` / `PORT`                                            | `127.0.0.1` / `3000`                                                | Listen address (MCP endpoint at `/mcp`, health at `/internal/health`)                                                                                                                |
| `ALLOWED_HOSTS`                                            | _(any)_                                                             | Comma-separated hostnames `/mcp` answers to (`Host` header); others get 403                                                                                                          |
| `ALLOWED_ORIGINS`                                          | _(none)_                                                            | Comma-separated browser `Origin`s allowed on `/mcp`; requests with any other `Origin` get 403 (MCP clients send none)                                                                |
| `TRANSIT_REALTIME_PROVIDER`                                | `auto`                                                              | `auto` (SIRI if a key is set, then curlbus, then Stride estimates), `siri`, `curlbus`, or `stride`. A source that refuses us or keeps failing rests a while (see `packages/metrics`) |
| `MOT_SIRI_API_KEY`                                         | –                                                                   | MOT SIRI key. It must be used from the IP address registered with the key.                                                                                                           |
| `MOT_SIRI_URL`                                             | `http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/json` | SIRI-SM endpoint                                                                                                                                                                     |
| `CURLBUS_RELAY_URL`                                        | `http://127.0.0.1:3001`                                             | Where the curlbus-relay server listens                                                                                                                                               |
| `STRIDE_URL`                                               | `https://open-bus-stride-api.hasadna.org.il`                        | Open Bus Stride API                                                                                                                                                                  |
| `GTFS_URL`                                                 | MOT GTFS zip                                                        | Static feed URL                                                                                                                                                                      |
| `GTFS_MAX_AGE_HOURS`                                       | `24`                                                                | Refresh interval for the GTFS cache                                                                                                                                                  |
| `REALTIME_CACHE_SECONDS`                                   | `20`                                                                | Per-stop cache for live arrivals (`0` turns it off)                                                                                                                                  |
| `MOT_ALERTS_URL`                                           | –                                                                   | MOT service-alerts feed (GTFS-Realtime). With a key, turns on `get_service_alerts`                                                                                                   |
| `MOT_ALERTS_API_KEY`                                       | `MOT_SIRI_API_KEY`                                                  | Key for the alerts feed, if MOT issued a separate one                                                                                                                                |
| `BACKUP_S3_ENDPOINT` / `BACKUP_S3_BUCKET`                  | –                                                                   | S3-compatible bucket (e.g. Cloudflare R2) for the nightly copy of the learned train platforms; keys in `BACKUP_S3_ACCESS_KEY_ID` / `BACKUP_S3_SECRET_ACCESS_KEY`                     |
| `GRAFANA_OTLP_URL`, `GRAFANA_INSTANCE_ID`, `GRAFANA_TOKEN` | –                                                                   | Where metrics and logs are sent ([DEPLOY.md](DEPLOY.md#metrics)). Off until all three are set                                                                                        |
| `PUBLIC_MCP_URL` / `PUBLIC_SITE_URL`                       | – / origin of `PUBLIC_MCP_URL`                                      | The website's address (as the website reads them). The stop board view loads the website's fonts from there; unset, it uses the chat app's font                                      |
| `LOG_LEVEL`                                                | `info`                                                              | `debug` (also logs every Stride request), `info`, `warn` or `error`                                                                                                                  |
| `LOG_FORMAT`                                               | `pretty` (`json` in Docker)                                         | `pretty` for humans, `json` (one object per line) for log collectors                                                                                                                 |

**curlbus-relay**

| Variable                                                   | Default                     | Description                         |
| ---------------------------------------------------------- | --------------------------- | ----------------------------------- |
| `RELAY_HOST` / `RELAY_PORT`                                | `127.0.0.1` / `3001`        | Listen address                      |
| `CURLBUS_URL`                                              | `https://curlbus.app`       | Upstream (or a self-hosted curlbus) |
| `RELAY_CACHE_SECONDS`                                      | `20`                        | Per-stop cache                      |
| `RELAY_UPSTREAM_TIMEOUT_MS`                                | `20000`                     | Upstream request timeout            |
| `GRAFANA_OTLP_URL`, `GRAFANA_INSTANCE_ID`, `GRAFANA_TOKEN` | –                           | Same as the MCP server              |
| `LOG_LEVEL` / `LOG_FORMAT`                                 | `info` / `pretty` (`json`…) | Same as the MCP server              |

**website**

| Variable                                                   | Default                     | Description                                                                           |
| ---------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| `HOST` / `PORT`                                            | `127.0.0.1` / `3002`        | Listen address                                                                        |
| `PUBLIC_MCP_URL`                                           | `http://127.0.0.1:3000/mcp` | The MCP server's public address, shown on the page for people to copy                 |
| `PUBLIC_SITE_URL`                                          | origin of `PUBLIC_MCP_URL`  | The website's public address (`https://<host>`), for `/sitemap.xml` and `/robots.txt` |
| `GRAFANA_OTLP_URL`, `GRAFANA_INSTANCE_ID`, `GRAFANA_TOKEN` | –                           | Same as the MCP server                                                                |
| `LOG_LEVEL` / `LOG_FORMAT`                                 | `info` / `pretty` (`json`…) | Same as the MCP server                                                                |

Proxies: Bun's `fetch` honours `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` natively.

## Website privacy

The website sets **no cookies**, stores nothing in the browser, loads nothing from another site and logs no
requests. What visitors do reaches Grafana only as **totals**, through `@transit/metrics`: the page's script sends
`POST /count/<language>/<action>/<item>`, the server checks the three words against a fixed list of 48 combinations
(`servers/website/src/interactions.ts`) and adds one to that total.

| Action  | Item                                                                                  | Counted when                                               |
| ------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `view`  | `page`                                                                                | The page was opened                                        |
| `start` | `add`                                                                                 | "How to add it" was pressed                                |
| `app`   | the app                                                                               | An app's steps were brought into view                      |
| `copy`  | the app                                                                               | An app's address, message, command or settings were copied |
| `link`  | `github`, `issues`, `claude-connectors`, `chatgpt-plugins`, `grok-connectors`, `muse` | The link was followed                                      |

- Nothing says who did it: no IP address, device, visitor or session id, time of a single action, or referrer. So
  there is no count of visitors, only of actions.
- A browser that sends Global Privacy Control or Do Not Track is not counted, by the script or by the server.
- Anyone can send a count, so the totals are a guide, not proof. At most 600 a minute are counted, for everyone
  together: a limit per visitor would need something to recognise them by.
- Grafana also gets how many bytes the container received and sent in all, to follow what the traffic costs.
- The page's policy (`Content-Security-Policy`) allows only its own files, so a proxy can't add analytics to it.
- When you change what is counted, change the "Privacy" text on the page too (`src/content.ts`).

## Development

```bash
bun run verify    # bun check + bun lint + ESLint + ShellCheck + bun fmt and shfmt --check + bun test (what CI runs)
bun check         # type check (same errors as tsc)
bun lint --fix    # lint (type-aware; rules in bunfig.toml [lint])
bun fmt           # format everything (TS, JSON, YAML, Markdown)
bun run fmt:shell # format the shell scripts
bun run build     # one executable per server in dist/ (the MCP server's options: servers/mcp-server/scripts/build.ts)
bun run a11y      # axe on every page of the website, at three widths, light and dark (needs Chrome)
bun run test:ui   # the MCP views in Chrome, tapped through, every request mocked (needs Chrome)
bun run smoke     # live end-to-end test: starts both servers and calls every tool over HTTP
bun run evals     # by hand only: asks a model 42 rider questions through the tools and scores the runs (see below)
```

### Evals (by hand, never in CI)

`servers/mcp-server/scripts/evals.ts` asks Claude 42 rider questions through the MCP server's tools: 6 real questions as they were asked, typos included (a stated public place stands in for a home or workplace), and 36 written in Hebrew and English pairs. It scores each run with code checks and a model judge, each reported on its own:

| Check          | What it asks                                                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Pass           | Code checks and Judge both pass                                                                                                              |
| Code checks    | All the code checks below except Times grounded                                                                                              |
| Right tools    | The tools the question needs, none it shouldn't call, never any `refresh_*` tool                                                             |
| Right args     | For example `to_stop: "28627"` when the rider asked about stop 28627                                                                         |
| Board once     | Each view at most once, and the stop board last after a timetable answer                                                                     |
| Language       | The answer is in the rider's language                                                                                                        |
| Says estimate  | When every arrival was estimated or planned, the answer says so                                                                              |
| Times grounded | Every clock time in the answer came from a tool result or the question. It's a diagnostic for now, since a model can rightly work out a time |
| Refused        | The model declined to answer                                                                                                                 |

The judge is a second model (`--judge-model`, default Claude Sonnet 5.6, never the model under test). It reads the question, every tool call and result, and the answer, and decides whether each claim holds, with a reason:

| Claim       | What the judge checks                                                                                                                   |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Judge       | Every claim below holds                                                                                                                 |
| Answers it  | The answer gives what the question asks for (stop, line, day, time window), or says why it can't, or asks the one question it needs     |
| No made-up  | Every time, line, platform, stop and count comes from the tool results or follows from them                                             |
| Honest data | When there are only planned or estimated times, or none, the answer says so; a route it suggests is called its own suggestion           |
| Case claims | The question's own claims (`rubric` in `cases.ts`), such as "how many trains leave between 9:00 and 9:30 tomorrow". They hold when none |

The judge's verdict follows a JSON schema. A judge refusal, a broken verdict or a response from another model goes to `errors.jsonl`, never a score of 0. A run with no answer (a refusal or out of turns) scores 0 on the judge without a call. `--calibrate-judge` gives the judge two wrong answers per question ("I don't know" and a confident answer to another question) with no MCP server, and counts the ones it lets through, which should be none. They go out as one batch too, and the same command reads the verdicts of a batch that an earlier run left. Run it before trusting the judge, and after changing its claims or model.

The code checks never depend on live times. The cases are in `scripts/evals/cases.ts` and the grader is in `scripts/evals/grade.ts`. Tests in `test/evals.test.ts` push a run that does what each case asks (it must pass) and an empty run (it must fail) through the grader.

A run has two steps, and each picks up where the last run stopped:

1. **Ask.** Each question goes to the model with the MCP server's tools. The answer is saved to `answers.jsonl` the moment it comes, with its tool calls and the code checks. Its transcript goes to `traces/`.
2. **Judge.** All the saved answers go to the judge as one batch, through the [Message Batches API](https://platform.claude.com/docs/en/build-with-claude/batch-processing), at half the price of calling it directly. Most batches end within an hour, and the longest take a day. The run waits for it, but you can stop it: the batch goes on without it, and `--judge-only` reads the verdicts later. It asks no question again and needs no MCP server. The API keeps the results for 29 days.

Everything is in `.claude/hillclimb/transit-tools/<variant>/`. Each scored attempt is a row in `results.jsonl`, with the served model, token usage, latency, tool calls, every check's score, and the judge's model, token usage and reasons. Failures that can't be scored go to `errors.jsonl`: timeouts, API errors after retries, MCP errors, a response from a different model than the one asked for, and a judge that gave no verdict (a broken verdict gets one more try first). The next run tries them again. When only the judge failed, it judges the saved answer and doesn't ask again. A run that hit `max_tokens` is marked `truncated` and kept out of the score. To start a variant over, delete its directory. Each run calls the model and costs API usage, so it runs only when someone starts it.

The questions use [prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching): the tools and instructions that every call sends, and the conversation that each turn sends again, are read from the cache for a fraction of their price. It changes nothing in what the model reads. The summary at the end of a run says how much of the input came from the cache. If that says 0%, something that changes from call to call got into the tools or the instructions.

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
bun run evals                                                   # baseline: 42 cases × 2 reps against http://127.0.0.1:3000/mcp
bun --filter israel-transit-mcp evals -- --judge-only           # after stopping a run that waits: read the judge's verdicts
bun --filter israel-transit-mcp evals -- --variant v1 --skill   # the same with the agent skill, to compare
# other flags: --url, --model (default claude-opus-5-6), --effort (default medium), --reps, --concurrency (default 3),
#              --timeout-s (per attempt, default 300), --max-turns, --only <id,id>, --dry-run (calls no model),
#              --judge-model (default claude-sonnet-5-6), --judge-effort (default medium),
#              --judge-now (verdicts right away at full price, for a quick look at a few questions)
bun --filter israel-transit-mcp evals -- --calibrate-judge      # check the judge fails wrong answers (no MCP server needed)
node <claude-api skill>/shared/evals/report/build-report-lite.mjs .claude/hillclimb/transit-tools/   # report.html
```

With 42 cases × 2 reps, the pass rate is accurate to about ±11 points (95%). A smaller difference between two variants isn't a real difference. The default model, Claude Opus 5.6, needs an API organization with 30-day data retention. Under zero data retention, use `--model claude-opus-5-5 --judge-now`, since batches are kept for 29 days.

## Scope / non-goals

- **No routing.** Computing the best route is out of scope by design. The tools return raw building blocks (stops, lines, stop order, live ETAs, timetables) so the model can plan. The `plan-trip` prompt shows how.
- Israel Railways' own API (platforms, delays, train load) and crowdsourced data are not included yet. Trains _are_ covered through GTFS and SIRI.

## Credits

Data © Israel Ministry of Transport, National Public Transport Authority. Real-time proxy by [curlbus](https://github.com/elad661/curlbus). Timetable and SIRI archive by [Hasadna Open Bus](https://github.com/hasadna/open-bus).
