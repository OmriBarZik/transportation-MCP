import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TransitService, UserError } from "./service.js";

export const SERVER_NAME = "israel-transit";
export const SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `Live and planned Israeli public transport data (buses, Israel Railways trains, light rail, share taxis) from the official Ministry of Transport feeds — the same sources used by Moovit, HopOn, Google Maps and Waze.

Typical flow:
1. search_stops — find a stop_code by name (Hebrew or English), city, or coordinates. The stop_code is the 5-digit number shown on the physical stop sign.
2. get_stop_arrivals — LIVE ETAs at that stop (all lines, or filter with line="347"). This is what "when does the bus come" means.
3. get_stop_schedule / get_line_schedule — PLANNED timetable (any date), useful for future trips or when no live data.
4. search_lines → get_line_stops — the ordered stops of a line (to know where to get off, or whether a line passes from A to B).
5. get_line_vehicles — recent positions of all vehicles on a line.

Notes: All times are Israel local time (Asia/Jerusalem). A "line number" (e.g. 5) exists in many cities and operators; a line_ref identifies one specific route+direction. Service is reduced on Friday afternoon/Saturday (Shabbat) and holidays. Trains appear as operator "רכבת ישראל"; their line_number is the train number. This server does not compute routes — combine the tools to plan trips yourself.`;

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 1) }] };
}

function fail(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const prefix = err instanceof UserError ? "" : "Upstream data source error: ";
  return { isError: true, content: [{ type: "text" as const, text: prefix + msg }] };
}

const wrap =
  <A>(fn: (a: A) => Promise<unknown>) =>
  async (a: A) => {
    try {
      return ok(await fn(a));
    } catch (err) {
      return fail(err);
    }
  };

const stopCode = z
  .string()
  .regex(/^\d{1,6}$/, "stop_code is the numeric code on the stop sign, e.g. 21472")
  .describe("Stop code — the number on the stop sign (e.g. \"21472\"). Get it from search_stops.");
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .describe("Service date YYYY-MM-DD (Israel time). Defaults to today. The MOT feed covers roughly the next 2 months.");
const lineRef = z.string().regex(/^\d+(,\d+)*$/).describe("line_ref (GTFS route_id / SIRI LineRef) from search_lines, get_stop_lines or get_stop_arrivals.");

const READ_ONLY = { readOnlyHint: true, openWorldHint: true, idempotentHint: true, destructiveHint: false } as const;

export function createServer(svc: TransitService): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "search_stops",
    {
      title: "Search stops & stations",
      description:
        "Find bus stops, train stations and light-rail stations in Israel by name (Hebrew or English, e.g. 'עזריאלי' / 'Azrieli'), street, city, or by proximity to coordinates. Returns stop_code values used by every other tool. Tip: names are usually '<street>/<cross street>' or '<landmark>/<street>'.",
      inputSchema: {
        query: z.string().optional().describe("Free text: stop name, landmark, street, or a stop code."),
        city: z.string().optional().describe("Filter by city, Hebrew or English (e.g. 'תל אביב', 'Haifa')."),
        lat: z.number().min(29).max(34).optional().describe("Latitude for proximity search."),
        lon: z.number().min(34).max(36).optional().describe("Longitude for proximity search."),
        radius_m: z.number().positive().max(5000).optional().describe("Radius in metres for proximity search (default 500, or 2000 when combined with query)."),
        limit: z.number().int().min(1).max(100).optional().describe("Max results (default 15)."),
      },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.searchStops(a)),
  );

  server.registerTool(
    "get_stop",
    {
      title: "Stop details",
      description:
        "Details of one stop: name, address, coordinates, nearby stops (e.g. the stop across the street), and all lines that serve it on a date with first/last times.",
      inputSchema: {
        stop_code: stopCode,
        include_lines: z.boolean().optional().describe("Include the lines serving this stop (default true)."),
        date,
      },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.getStop(a)),
  );

  server.registerTool(
    "get_stop_arrivals",
    {
      title: "Live arrivals at a stop",
      description:
        "REAL-TIME arrivals at a stop from the MOT SIRI feed (the live GPS-based ETAs shown in Moovit/HopOn/stop displays). Returns every approaching line grouped by line, with minutes until arrival, ETA, vehicle id and live vehicle position. Filter with `line` (public number, e.g. '347') or `line_ref` to answer 'when does line X arrive at stop Y'.",
      inputSchema: {
        stop_code: stopCode,
        line: z.string().optional().describe("Only this public line number (e.g. '5', '480', or a train number)."),
        line_ref: lineRef.optional(),
        max_minutes: z.number().int().min(1).max(180).optional().describe("Look-ahead window in minutes (default 60)."),
        limit_per_line: z.number().int().min(1).max(20).optional().describe("Max upcoming arrivals listed per line (default 4)."),
      },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.getStopArrivals(a)),
  );

  server.registerTool(
    "get_stop_schedule",
    {
      title: "Planned timetable at a stop",
      description:
        "PLANNED (scheduled) departures at a stop from the official MOT GTFS timetable, for now or any date/time. Use for future trips, or to compare with live data.",
      inputSchema: {
        stop_code: stopCode,
        line: z.string().optional().describe("Only this public line number."),
        line_ref: lineRef.optional(),
        date,
        from_time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe("Start time HH:MM Israel time (default: now for today, 00:00 otherwise)."),
        hours: z.number().min(0.25).max(24).optional().describe("Window length in hours (default 2)."),
        limit: z.number().int().min(1).max(500).optional().describe("Max departures (default 100)."),
      },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.getStopSchedule(a)),
  );

  server.registerTool(
    "get_stop_lines",
    {
      title: "Lines serving a stop",
      description: "All lines that stop at a stop on a date, with destination, operator, number of trips and first/last times.",
      inputSchema: { stop_code: stopCode, date },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.getStopLines(a)),
  );

  server.registerTool(
    "search_lines",
    {
      title: "Search lines",
      description:
        "Find lines (routes) by public number and/or operator and/or text in origin/destination (e.g. line_number='480', text='ירושלים'). Each direction/variant has its own line_ref. mode can be bus, rail, light_rail, share_taxi, cable_car.",
      inputSchema: {
        line_number: z.string().optional().describe("Public line number, e.g. '1', '480', or a train number."),
        operator: z.string().optional().describe("Operator name (Hebrew/English) or operator_id, e.g. 'Egged', 'דן', '3'."),
        text: z.string().optional().describe("Words that must appear in origin/destination (city or stop), Hebrew or English."),
        mode: z.enum(["bus", "rail", "light_rail", "subway", "share_taxi", "cable_car", "demand_responsive", "ferry"]).optional(),
        limit: z.number().int().min(1).max(200).optional().describe("Max results (default 30)."),
      },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.searchLines(a)),
  );

  server.registerTool(
    "get_line_stops",
    {
      title: "Stops of a line",
      description:
        "Ordered list of stops of a line (one direction), with planned minutes and km from the first stop. Use it to check whether a line goes from stop A to stop B (A must come before B) and to estimate ride time.",
      inputSchema: { line_ref: lineRef, date },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.getLineStops(a)),
  );

  server.registerTool(
    "get_line_schedule",
    {
      title: "Line timetable",
      description:
        "All planned departure times of a line on a date — from its first stop by default, or the passing times at a given stop_code.",
      inputSchema: {
        line_ref: lineRef,
        date,
        stop_code: stopCode.optional(),
        from_time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe("HH:MM, default 00:00"),
        hours: z.number().min(0.25).max(28).optional().describe("Window length in hours (default whole service day)."),
      },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.getLineSchedule(a)),
  );

  server.registerTool(
    "get_line_vehicles",
    {
      title: "Vehicle positions on a line",
      description:
        "Recent GPS positions of all vehicles currently running on a line (from SIRI, via the Open Bus archive; typically a few minutes delayed). Shows how far along each trip is.",
      inputSchema: {
        line_ref: lineRef,
        minutes_back: z.number().int().min(1).max(120).optional().describe("How far back to look for positions (default 20)."),
      },
      annotations: READ_ONLY,
    },
    wrap((a) => svc.getLineVehicles(a)),
  );

  server.registerTool(
    "list_operators",
    {
      title: "List operators",
      description: "All public transport operators (agencies) in the MOT feed: Egged, Dan, Metropoline, Israel Railways, light rail operators, etc.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    wrap(() => svc.listOperators()),
  );

  server.registerTool(
    "get_data_sources_status",
    {
      title: "Data sources status",
      description: "Which upstream data sources this server uses, feed freshness, and which real-time provider is active.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    wrap(() => svc.dataSourcesStatus()),
  );

  server.registerResource(
    "data-sources",
    "israel-transit://data-sources",
    { title: "Where the data comes from", description: "Explanation of the Israeli public transport data sources", mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: DATA_SOURCES_MD }] }),
  );

  server.registerPrompt(
    "when-is-my-bus",
    {
      title: "When is my bus?",
      description: "Find when a given line arrives at a stop (or all lines at a stop).",
      argsSchema: {
        stop: z.string().describe("Stop name, landmark or stop code"),
        line: z.string().optional().describe("Line number (optional)"),
        city: z.string().optional().describe("City (optional)"),
      },
    },
    ({ stop, line, city }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `I'm at "${stop}"${city ? ` in ${city}` : ""}. ${line ? `When does line ${line} arrive?` : "Which lines arrive soon, and when?"}\n\nUse search_stops to resolve the stop (if several candidates, prefer ones served by ${line ? `line ${line}` : "many lines"}; check get_stop_lines if unsure), then get_stop_arrivals${line ? ` with line="${line}"` : ""}. If there is no live data, fall back to get_stop_schedule and say so.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "plan-trip",
    {
      title: "Plan a trip with live data",
      description: "Guide the model to plan a public-transport trip between two places using the raw tools.",
      argsSchema: {
        from: z.string().describe("Origin (place, address, or stop)"),
        to: z.string().describe("Destination"),
        when: z.string().optional().describe("Departure time (default: now)"),
      },
    },
    ({ from, to, when }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Plan a public transport trip in Israel from "${from}" to "${to}"${when ? ` departing ${when}` : " leaving now"}.\n\nApproach: (1) search_stops near the origin and destination; (2) get_stop_lines for candidate origin stops and destination stops and look for common line_refs; (3) confirm direction/order with get_line_stops; (4) if there's no direct line, look for a transfer stop shared by lines from each side; (5) use get_stop_arrivals for live departure times (or get_stop_schedule for future times) and the minutes_from_start in get_line_stops to estimate arrival. Present 1–3 options with walking, waiting, ride time and transfers.`,
          },
        },
      ],
    }),
  );

  return server;
}

export const DATA_SOURCES_MD = `# Israeli public transport data sources

All Israeli journey-planning apps (Moovit, HopOn, Google Maps, Waze, the operators' apps, Kol-Kav *8787) consume the same two official feeds published by the **Ministry of Transport (MOT) – National Public Transport Authority**:

| Feed | What | How this server uses it |
|---|---|---|
| **GTFS** (static) — https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip | Stops, lines, operators, full timetables. Updated nightly, ~2 months ahead. | Stops/lines/operators are downloaded (only the needed tables, via HTTP range requests) and indexed locally. |
| **SIRI-SM** (real-time) — http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/ | Live ETAs + vehicle GPS for each stop, produced from operator AVL systems. Requires a free MOT key bound to a fixed IP. | \`get_stop_arrivals\`. Directly when \`MOT_SIRI_API_KEY\` is set, otherwise via the public **curlbus.app** proxy of the same feed. |

Additional community infrastructure:

* **Open Bus Stride** (Hasadna – the Public Knowledge Workshop) — https://open-bus-stride-api.hasadna.org.il — a public database of every daily GTFS feed and every SIRI vehicle position since 2019. Used for timetables (stop_times) and recent vehicle positions.
* **curlbus** (open source, github.com/elad661/curlbus) — a key-less JSON/terminal proxy of MOT SIRI.

Not used (yet): Israel Railways' own website API (live platform & delay data; requires a subscription key), and crowdsourced data (Moovit/Waze user reports), which is proprietary.

Identifiers: \`stop_code\` = number on the stop sign (GTFS stop_code = SIRI MonitoringRef). \`line_ref\` = GTFS route_id = SIRI LineRef (one direction/variant of a line). \`makat\` = the MOT's official line licence number shared by both directions.
`;
