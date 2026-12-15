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

| Tool | What it returns | Source |
|---|---|---|
| `search_stops` | Stops and stations by name (HE/EN), street, city, or lat/lon radius | MOT GTFS (local index) |
| `get_stop` | Stop details, nearby stops (e.g. the stop across the street), lines serving it | GTFS + Stride |
| `get_stop_arrivals` | **Live ETAs** at a stop, grouped by line: minutes, ETA, vehicle id, live GPS position, optional line filter | **SIRI-SM** (MOT direct or curlbus) |
| `get_stop_schedule` | Planned departures at a stop for any date/time window | GTFS via Stride |
| `get_stop_lines` | All lines at a stop on a date with first/last times and trip count | GTFS via Stride |
| `search_lines` | Lines by number / operator / origin-destination text / mode | GTFS (local index) |
| `get_line_stops` | Ordered stops of a line with planned minutes and km from start | GTFS via Stride |
| `get_line_schedule` | All departure times of a line (at origin or at any stop) | GTFS via Stride |
| `get_line_vehicles` | Recent positions of all vehicles on a line | SIRI archive (Stride) |
| `list_operators` | All operators (Egged, Dan, Israel Railways, …) | GTFS |
| `get_data_sources_status` | Feed freshness and active real-time provider | – |

Also provided: resource `israel-transit://data-sources` (what the data is and where it comes from) and prompts `when-is-my-bus` and `plan-trip`.

All times are Israel local time (`Asia/Jerusalem`), returned both as `HH:MM` and ISO 8601 with offset.

## Data sources (short version)

| | |
|---|---|
| **Static** | MOT GTFS, `gtfs.mot.gov.il` (nightly). Only `agency`, `routes`, `stops`, `translations` (~2.5MB of the 140MB zip) are fetched with HTTP Range requests and cached on disk. |
| **Real-time** | MOT **SIRI-SM**. Used directly if you have a MOT key (`MOT_SIRI_API_KEY`). Otherwise the server uses [curlbus.app](https://curlbus.app), a public open-source proxy of the same feed. |
| **Timetables / vehicle history** | [Open Bus Stride](https://open-bus-stride-api.hasadna.org.il/docs) by Hasadna, a public database of all GTFS and SIRI data. |

Full research (Hebrew): [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Install & run

Requires Node.js ≥ 20.

```bash
git clone https://github.com/OmriBarZik/transportation-MCP.git
cd transportation-MCP
npm install        # also builds via the "prepare" script
node dist/index.js # stdio transport
```

### Claude Code

```bash
claude mcp add israel-transit -- node /absolute/path/to/transportation-MCP/dist/index.js
```

### Claude Desktop / Cursor / any MCP client (`mcpServers` config)

```json
{
  "mcpServers": {
    "israel-transit": {
      "command": "node",
      "args": ["/absolute/path/to/transportation-MCP/dist/index.js"],
      "env": { "MOT_SIRI_API_KEY": "optional" }
    }
  }
}
```

### Remote / HTTP (Streamable HTTP transport)

```bash
PORT=3000 HOST=0.0.0.0 node dist/index.js --http
# MCP endpoint: http://<host>:3000/mcp   health: /health
```

## Configuration (environment variables)

| Variable | Default | Description |
|---|---|---|
| `TRANSIT_REALTIME_PROVIDER` | `auto` | `auto` (SIRI if a key is set, falling back to curlbus), `siri`, or `curlbus` |
| `MOT_SIRI_API_KEY` | – | MOT SIRI key. It must be used from the IP address registered with the key. |
| `MOT_SIRI_URL` | `http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/json` | SIRI-SM endpoint |
| `CURLBUS_URL` | `https://curlbus.app` | Point to a self-hosted curlbus if you like |
| `STRIDE_URL` | `https://open-bus-stride-api.hasadna.org.il` | Open Bus Stride API |
| `GTFS_URL` | MOT GTFS zip | Static feed URL |
| `TRANSIT_CACHE_DIR` | `~/.cache/israel-transit-mcp` | Where GTFS tables are cached |
| `GTFS_MAX_AGE_HOURS` | `24` | Refresh interval for the GTFS cache |
| `REALTIME_CACHE_SECONDS` | `20` | Per-stop cache for live arrivals (protects upstreams) |
| `HTTPS_PROXY` | – | Respected automatically |

## Development

```bash
npm test          # unit tests (offline, fixtures)
npm run build
npm run smoke     # live end-to-end test: spawns the server and calls every tool
node scripts/call.mjs '[["get_stop_arrivals",{"stop_code":"21472","line":"347"}]]'
```

Layout:

```
src/
  index.ts            entry: stdio or --http
  server.ts           MCP tool/resource/prompt registration
  service.ts          high-level operations (what each tool returns)
  realtime.ts         real-time provider selection + caching + fallback
  sources/
    gtfs-static.ts    MOT GTFS download (range requests), parsing, search indexes
    zip-range.ts      reads single entries from a remote ZIP via HTTP Range
    siri.ts           MOT SIRI-SM client + parser
    curlbus.ts        curlbus client + parser
    stride.ts         Open Bus Stride API client
```

## Scope / non-goals

- **No routing.** Computing the best route is out of scope by design. The tools return raw building blocks (stops, lines, stop order, live ETAs, timetables) so the model can plan. The `plan-trip` prompt shows how.
- Israel Railways' own API (platforms, delays, train load) and crowdsourced data are not included yet. Trains *are* covered through GTFS and SIRI.

## Credits

Data © Israel Ministry of Transport, National Public Transport Authority. Real-time proxy by [curlbus](https://github.com/elad661/curlbus). Timetable and SIRI archive by [Hasadna Open Bus](https://github.com/hasadna/open-bus).
