import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Subprocess } from "bun";
import type { StartServerProps } from "./smoke.types.ts";

type ToolCall = { name: string; args: Record<string, unknown>; expectError?: boolean };

const RELAY_PORT = "3101";
const RELAY_URL = `http://127.0.0.1:${RELAY_PORT}`;
const MCP_PORT = "3100";
const MCP_URL = `http://127.0.0.1:${MCP_PORT}`;
const PREVIEW_LENGTH = Number(process.env.SHOW ?? "800");
/** How long to wait for a fresh server to index the planned timetable, which most tools need. */
const TIMETABLE_WAIT_MS = 15 * 60 * 1000;
const PACKAGE_DIR = new URL("..", import.meta.url).pathname;
const RELAY_DIR = new URL("../../curlbus-relay/", import.meta.url).pathname;

/**
 * The next Sunday to Thursday in Israel (today if it is one), as YYYY-MM-DD:
 * line 347 doesn't run on Shabbat, so the line calls ask for a weekday.
 */
function nextWeekday(): string {
  const day = new Date(
    `${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" })}T12:00:00Z`,
  );
  while (day.getUTCDay() === 5 || day.getUTCDay() === 6) {
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return day.toISOString().slice(0, 10);
}
const WEEKDAY = nextWeekday();

const CALLS: ToolCall[] = [
  { name: "get_data_sources_status", args: {} },
  { name: "search_stops", args: { query: "עזריאלי", city: "תל אביב", limit: 5 } },
  { name: "search_stops", args: { query: "Azrieli", limit: 3 } },
  { name: "search_stops", args: { lat: 32.0745, lon: 34.7906, radius_m: 200, limit: 5 } },
  { name: "get_stop_arrivals", args: { stop_code: "21472", line: "347" } },
  { name: "get_stop_arrivals", args: { stop_code: "21472", max_minutes: 15, limit_per_line: 2 } },
  { name: "get_nearby_departures", args: { lat: 32.0745, lon: 34.7906, radius_m: 200, limit: 5 } },
  { name: "get_stop_schedule", args: { stop_code: "21472", line: "347", hours: 3 } },
  { name: "get_stop_lines", args: { stop_code: "21472" } },
  { name: "search_lines", args: { line_number: "347", text: "רעננה" } },
  { name: "get_line_stops", args: { line_ref: "10933", date: WEEKDAY } },
  { name: "get_line_schedule", args: { line_ref: "10933", date: WEEKDAY } },
  { name: "get_trip", args: { line_ref: "10933", date: WEEKDAY, time: "12:00" } },
  { name: "get_trip", args: { line_ref: "999999999999" }, expectError: true },
  { name: "get_line_vehicles", args: { line_ref: "10933" } },
  { name: "get_stop", args: { stop_code: "21472", include_lines: false } },
  { name: "list_operators", args: {} },
  { name: "get_stop_arrivals", args: { stop_code: "99999" }, expectError: true },
  // HaShalom to Tel Aviv Center: trains always go on from one to the other (none on Shabbat, still no error).
  { name: "get_stop_schedule", args: { stop_code: "17046", to_stop: "17038", hours: 3 } },
  { name: "get_stop_arrivals", args: { stop_code: "17046", to_stop: "17038" } },
  { name: "get_stop_schedule", args: { stop_code: "17046", to_stop: "17046" }, expectError: true },
  // From the German Colony in Haifa to the Old City of Acre: by train and then a bus, or by buses alone.
  {
    name: "get_route_times",
    args: {
      ways: [
        {
          legs: [
            { walk_minutes: 9 },
            { from_stop: "17016", to_stop: "17012", mode: "rail" },
            { walk_minutes: 2 },
            { from_stop: "53600", to_stop: "57548" },
          ],
        },
        {
          legs: [
            { from_stop: "47214", to_stop: "47489" },
            { walk_minutes: 2 },
            { from_stop: "43009", to_stop: "52688" },
            { from_stop: "52688", to_stop: "57548" },
          ],
        },
      ],
    },
  },
  {
    name: "show_routes",
    args: {
      from: "German Colony, Haifa",
      to: "Old City, Acre",
      pick: { way: 1, reason: "No traffic on the way." },
      ways: [{ legs: [{ from_stop: "17016", to_stop: "17012", mode: "rail" }] }],
    },
  },
  // The tools only the view calls: they must still answer over MCP.
  { name: "refresh_stop_board", args: { stop_code: "21472" } },
  { name: "refresh_trip", args: { line_ref: "10933", date: WEEKDAY, time: "12:00" } },
  { name: "refresh_line_map", args: { line_ref: "10933" } },
  {
    name: "refresh_routes",
    args: {
      from: "German Colony, Haifa",
      to: "Old City, Acre",
      ways: [{ legs: [{ from_stop: "17016", to_stop: "17012", mode: "rail" }] }],
      language: "he",
    },
  },
  { name: "search_lines", args: { line_number: "1", mode: "light_rail" } },
];

/** Text of an MCP content block, or "" for non-text blocks. */
function textOf(block: unknown): string {
  if (typeof block === "object" && block !== null && "text" in block) {
    return typeof block.text === "string" ? block.text : "";
  }
  return "";
}

/** Write one line to stdout. */
function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

/** Start `bun src/index.ts` in a server package and wait until its /internal/health answers. */
async function startServer({ name, cwd, baseUrl, env }: StartServerProps): Promise<Subprocess> {
  const child = Bun.spawn([process.execPath, "src/index.ts"], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "inherit", "inherit"],
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const health = await fetch(`${baseUrl}/internal/health`);
      if (health.ok) {
        return child;
      }
    } catch {
      // Not listening yet.
    }
    await Bun.sleep(100);
  }
  child.kill();
  throw new Error(`${name} did not start`);
}

/** The planned timetable's state from get_data_sources_status: not_loaded, building, ready or failed. */
async function timetableState(client: Client): Promise<string> {
  const result = await client.callTool({ name: "get_data_sources_status", arguments: {} });
  const content: unknown[] = Array.isArray(result.content) ? result.content : [];
  try {
    const status: unknown = JSON.parse(content.map(textOf).join(""));
    if (typeof status === "object" && status !== null && "planned_timetable" in status) {
      const timetable = status.planned_timetable;
      if (typeof timetable === "object" && timetable !== null && "state" in timetable) {
        return String(timetable.state);
      }
    }
  } catch {
    // Not JSON: report it as unknown and keep waiting.
  }
  return "unknown";
}

/**
 * A fresh server (as on a CI runner) downloads and indexes the MOT timetable
 * before most tools can answer. Wait for it, so the smoke test checks the
 * tools and not how long the first index takes.
 */
async function waitForTimetable(client: Client): Promise<string> {
  const started = Date.now();
  let state = await timetableState(client);
  while (state !== "ready" && state !== "failed" && Date.now() - started < TIMETABLE_WAIT_MS) {
    await Bun.sleep(10_000);
    state = await timetableState(client);
  }
  print(`Planned timetable: ${state} after ${Math.round((Date.now() - started) / 1000)} s`);
  return state;
}

/**
 * Live end-to-end check: starts the relay and the MCP server, connects over
 * Streamable HTTP and calls every tool against the real feeds.
 * Exits non-zero if any call fails unexpectedly, so CI can run it on a schedule.
 */
async function main(): Promise<number> {
  const relay = await startServer({
    name: "curlbus-relay",
    cwd: RELAY_DIR,
    baseUrl: RELAY_URL,
    env: { RELAY_PORT },
  });
  const mcp = await startServer({
    name: "mcp-server",
    cwd: PACKAGE_DIR,
    baseUrl: MCP_URL,
    env: {
      PORT: MCP_PORT,
      CURLBUS_RELAY_URL: RELAY_URL,
    },
  });
  const client = new Client({ name: "smoke", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", MCP_URL)));
  let failures = 0;
  try {
    const { tools } = await client.listTools();
    print(`Tools: ${tools.map((tool) => tool.name).join(", ")}`);
    await waitForTimetable(client);
    for (const call of CALLS) {
      const started = Date.now();
      const result = await client.callTool({ name: call.name, arguments: call.args });
      const isError = Boolean(result.isError);
      const content: unknown[] = Array.isArray(result.content) ? result.content : [];
      const text = content.map(textOf).join("\n");
      const unexpected = isError !== Boolean(call.expectError);
      if (unexpected) {
        failures++;
      }
      print(
        `\n### ${unexpected ? "FAIL" : "ok"} ${call.name} ${JSON.stringify(call.args)} — ${Date.now() - started}ms${isError ? " (error result)" : ""}`,
      );
      print(text.slice(0, PREVIEW_LENGTH));
    }
  } finally {
    await client.close();
    mcp.kill();
    relay.kill();
  }
  print(`\n${CALLS.length - failures}/${CALLS.length} calls behaved as expected`);
  return failures ? 1 : 0;
}

process.exitCode = await main();
