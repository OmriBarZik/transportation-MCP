# israel-transit-mcp 🚌🚆

**MCP server for live Israeli public transport data** – real-time arrivals (SIRI), stops, lines, timetables and vehicle positions for every bus, train, light rail and share-taxi line in Israel. It gives LLMs and agents the same official raw data that Moovit, HopOn and Google Maps are built on, so they can plan trips themselves.

> **בעברית:** שרת MCP שחושף למודלים ולאג'נטים את המידע החי של התחבורה הציבורית בישראל: מתי קו מגיע לתחנה, אילו קווים עוברים בתחנה, לו"ז מתוכנן, תחנות של קו ומיקומי רכבים. המידע מגיע מאותם מקורות רשמיים של משרד התחבורה (GTFS + SIRI) שמשמשים את מוביט, הופון ו-Google Maps. השרת לא מחשב את המסלול הטוב ביותר. הוא נותן למודל את המידע כדי לתכנן בעצמו. המחקר על מקורות המידע נמצא ב-[docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

Examples of what an agent can now answer:

- "When does line 347 arrive at Azrieli Mall?" → `search_stops` → `get_stop_arrivals {stop_code, line: "347"}`
- "Show me all the lines at this stop and when they arrive" → `get_stop_arrivals {stop_code}`
- "Which train leaves Tel Aviv Center for Jerusalem next?" → `get_stop_arrivals {stop_code: "17038"}`
- "Does line 480 pass through stop X before Y? How long is the ride?" → `search_lines` → `get_line_stops`
- "What's the timetable of line 1 tomorrow?" → `get_line_schedule`

## Tools

| Tool                      | What it returns                                                                                             | Source                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `search_stops`            | Stops and stations by name (HE/EN), street, city, or lat/lon radius                                         | MOT GTFS (local index)              |
| `get_stop`                | Stop details, nearby stops (e.g. the stop across the street), lines serving it                              | GTFS + Stride                       |
| `get_stop_arrivals`       | **Live ETAs** at a stop, grouped by line: minutes, ETA, vehicle id, live GPS position, optional line filter | **SIRI-SM** (MOT direct or curlbus) |
| `get_stop_schedule`       | Planned departures at a stop for any date/time window                                                       | GTFS via Stride                     |
| `get_stop_lines`          | All lines at a stop on a date with first/last times and trip count                                          | GTFS via Stride                     |
| `search_lines`            | Lines by number / operator / origin-destination text / mode                                                 | GTFS (local index)                  |
| `get_line_stops`          | Ordered stops of a line with planned minutes and km from start                                              | GTFS via Stride                     |
| `get_line_schedule`       | All departure times of a line (at origin or at any stop)                                                    | GTFS via Stride                     |
| `get_line_vehicles`       | Recent positions of all vehicles on a line                                                                  | SIRI archive (Stride)               |
| `list_operators`          | All operators (Egged, Dan, Israel Railways, …)                                                              | GTFS                                |
| `get_data_sources_status` | Feed freshness and active real-time provider                                                                | –                                   |

Also provided: resource `israel-transit://data-sources` (what the data is and where it comes from) and prompts `when-is-my-bus` and `plan-trip`.

All times are Israel local time (`Asia/Jerusalem`), returned both as `HH:MM` and ISO 8601 with offset.

## Data sources (short version)

|                                  |                                                                                                                                                                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Static**                       | MOT GTFS, `gtfs.mot.gov.il` (nightly). Only `agency`, `routes`, `stops`, `translations` (~2.5MB of the 140MB zip) are fetched with HTTP Range requests and cached on disk.                                              |
| **Real-time**                    | MOT **SIRI-SM**. Used directly if you have a MOT key (`MOT_SIRI_API_KEY`). Otherwise the server uses [curlbus.app](https://curlbus.app), a public open-source proxy of the same feed, through the curlbus-relay server. |
| **Timetables / vehicle history** | [Open Bus Stride](https://open-bus-stride-api.hasadna.org.il/docs) by Hasadna, a public database of all GTFS and SIRI data.                                                                                             |

Full research (Hebrew): [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Architecture

This repo is a **pnpm workspace** with two independent servers, each its own process:

```
┌──────────────┐  stdio / HTTP  ┌──────────────────────┐  HTTP (loopback)  ┌────────────────┐  HTTPS  ┌──────────────┐
│  MCP client  │ ─────────────▶ │ packages/mcp-server  │ ────────────────▶ │ packages/      │ ──────▶ │ curlbus.app  │
│ (Claude, …)  │                │  (israel-transit-mcp)│                   │ curlbus-relay  │         └──────────────┘
└──────────────┘                └──────────┬───────────┘                   └────────────────┘
                                           │ HTTPS: MOT GTFS, MOT SIRI (optional key), Open Bus Stride
```

- **`packages/mcp-server`** – the MCP server (tools, prompts, resource). It never talks to curlbus directly.
- **`packages/curlbus-relay`** – a tiny HTTP server whose only job is to fetch live arrivals from curlbus
  (`GET /stops/<stop_code>`, `GET /health`). It validates the stop code, caches each stop for a few seconds
  and de-duplicates concurrent requests, so every MCP server instance shares one upstream connection and cache.

Both run under the Node.js **permission model** (`--permission`) with only the grants they need:

| Server        | Network       | Reads                            | Writes                         | Child processes / workers / addons |
| ------------- | ------------- | -------------------------------- | ------------------------------ | ---------------------------------- |
| mcp-server    | `--allow-net` | its package dir + `node_modules` | `packages/mcp-server/.cache/*` | denied                             |
| curlbus-relay | `--allow-net` | its package dir + `node_modules` | none                           | denied                             |

The GTFS cache path is fixed in code (`src/paths.ts`) and only an allowlist of file names can be read or written
there; no environment variable or tool argument can change it.

## Install & run

Requires **Node.js 26 LTS** (`.nvmrc`) and **pnpm** (`packageManager` in `package.json`). Node runs the TypeScript
sources natively, so there is no build step.

```bash
git clone https://github.com/OmriBarZik/transportation-MCP.git
cd transportation-MCP
pnpm install
pnpm start          # starts both servers (relay on :3001, MCP on stdio by default)
```

Or start each server separately:

```bash
pnpm --filter curlbus-relay start
pnpm --filter israel-transit-mcp start
```

### Claude Code / Claude Desktop / Cursor (`mcpServers` config)

Start the relay first (`pnpm --filter curlbus-relay start`, e.g. as a system service), then point the client at the
MCP server. Use absolute paths in the permission flags, since the client chooses the working directory:

```json
{
  "mcpServers": {
    "israel-transit": {
      "command": "node",
      "args": [
        "--use-env-proxy",
        "--permission",
        "--allow-net",
        "--allow-fs-read=/abs/path/transportation-MCP",
        "--allow-fs-write=/abs/path/transportation-MCP/packages/mcp-server/.cache/*",
        "/abs/path/transportation-MCP/packages/mcp-server/src/index.ts"
      ],
      "env": { "MOT_SIRI_API_KEY": "optional" }
    }
  }
}
```

### Docker (both servers)

```bash
docker compose up -d        # MCP endpoint: http://127.0.0.1:3000/mcp
```

`compose.yaml` runs both images read-only, with all Linux capabilities dropped; the relay is only reachable from
the MCP server's network. Published images: `ghcr.io/omribarzik/transportation-mcp/mcp-server` and
`ghcr.io/omribarzik/transportation-mcp/curlbus-relay`.

### Remote / HTTP (Streamable HTTP transport)

```bash
TRANSIT_TRANSPORT=http PORT=3000 HOST=0.0.0.0 pnpm --filter israel-transit-mcp start
# MCP endpoint: http://<host>:3000/mcp   health: /health
```

## Configuration (environment variables only)

All configuration is via environment variables, validated at startup by each server's `src/env.ts` (zod). An
invalid value stops the server with a message listing every bad variable. Each package also loads a `.env` file
next to its `package.json` if present (see `.env.example`).

**mcp-server**

| Variable                    | Default                                                             | Description                                                                  |
| --------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `TRANSIT_TRANSPORT`         | `stdio`                                                             | `stdio` or `http` (Streamable HTTP)                                          |
| `HOST` / `PORT`             | `127.0.0.1` / `3000`                                                | Listen address when `TRANSIT_TRANSPORT=http`                                 |
| `TRANSIT_REALTIME_PROVIDER` | `auto`                                                              | `auto` (SIRI if a key is set, falling back to curlbus), `siri`, or `curlbus` |
| `MOT_SIRI_API_KEY`          | –                                                                   | MOT SIRI key. It must be used from the IP address registered with the key.   |
| `MOT_SIRI_URL`              | `http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/json` | SIRI-SM endpoint                                                             |
| `CURLBUS_RELAY_URL`         | `http://127.0.0.1:3001`                                             | Where the curlbus-relay server listens                                       |
| `STRIDE_URL`                | `https://open-bus-stride-api.hasadna.org.il`                        | Open Bus Stride API                                                          |
| `STRIDE_DEBUG`              | `false`                                                             | Log every Stride request URL                                                 |
| `GTFS_URL`                  | MOT GTFS zip                                                        | Static feed URL                                                              |
| `GTFS_MAX_AGE_HOURS`        | `24`                                                                | Refresh interval for the GTFS cache                                          |
| `REALTIME_CACHE_SECONDS`    | `20`                                                                | Per-stop cache for live arrivals                                             |

**curlbus-relay**

| Variable                    | Default               | Description                         |
| --------------------------- | --------------------- | ----------------------------------- |
| `RELAY_HOST` / `RELAY_PORT` | `127.0.0.1` / `3001`  | Listen address                      |
| `CURLBUS_URL`               | `https://curlbus.app` | Upstream (or a self-hosted curlbus) |
| `RELAY_CACHE_SECONDS`       | `20`                  | Per-stop cache                      |
| `RELAY_UPSTREAM_TIMEOUT_MS` | `20000`               | Upstream request timeout            |

Proxies: both servers start with Node's `--use-env-proxy`, so `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` are honoured
by `fetch` natively (no `undici` dependency).

## Development

```bash
pnpm check        # oxlint (type-aware + TypeScript type check) + oxfmt --check + node:test
pnpm format       # format everything (TS, JSON, YAML, Markdown)
pnpm smoke        # live end-to-end test: starts both servers and calls every tool
```

CI/CD (`.github/workflows/`):

| Workflow    | When                    | What                                                                                                          |
| ----------- | ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `ci.yml`    | every push to main, PRs | `pnpm lint` (type-aware oxlint + type check, warnings fail), `format:check`, tests; builds both Docker images |
| `cd.yml`    | push to main, `v*` tags | runs CI, then publishes both images to GHCR (`latest`, `sha-…`, semver tags) with provenance + SBOM           |
| `smoke.yml` | every 6 hours, manual   | live end-to-end test against the real feeds                                                                   |

Type checking is done by oxlint's type-aware mode (`oxlint-tsgolint`, the Go port of TypeScript), so there is still
no `typescript` package or build step.
Code rules are in [CONTRIBUTING.md](CONTRIBUTING.md).

Layout:

```
packages/
  curlbus-relay/src/
    index.ts            entry: HTTP server
    env.ts              all env vars, validated
    relay.ts            GET /stops/<code> → curlbus, with cache + de-duplication
  mcp-server/src/
    index.ts            entry: stdio or HTTP (TRANSIT_TRANSPORT)
    env.ts              all env vars, validated
    paths.ts            the fixed GTFS cache directory
    server.ts           builds the MCP server
    tools/              one file per tool
    prompts/            one file per prompt
    resources/          data-sources resource
    service.ts          high-level operations (what each tool returns)
    realtime.ts         real-time provider selection + caching + fallback
    sources/
      gtfs-static.ts    MOT GTFS download (range requests), parsing, search indexes
      zip-range.ts      reads single entries from a remote ZIP via HTTP Range
      siri.ts           MOT SIRI-SM client + parser
      curlbus.ts        client of the curlbus-relay + parser
      stride.ts         Open Bus Stride API client
```

Every `*.ts` with types has a matching `*.types.ts`.

## Scope / non-goals

- **No routing.** Computing the best route is out of scope by design. The tools return raw building blocks (stops, lines, stop order, live ETAs, timetables) so the model can plan. The `plan-trip` prompt shows how.
- Israel Railways' own API (platforms, delays, train load) and crowdsourced data are not included yet. Trains _are_ covered through GTFS and SIRI.

## Credits

Data © Israel Ministry of Transport, National Public Transport Authority. Real-time proxy by [curlbus](https://github.com/elad661/curlbus). Timetable and SIRI archive by [Hasadna Open Bus](https://github.com/hasadna/open-bus).
