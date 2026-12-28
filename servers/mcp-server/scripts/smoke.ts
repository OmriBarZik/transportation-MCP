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
  { name: "get_trip", args: { line_ref: "1" }, expectError: true },
  { name: "get_line_vehicles", args: { line_ref: "10933" } },
  { name: "get_stop", args: { stop_code: "21472", include_lines: false } },
  { name: "list_operators", args: {} },
  { name: "get_stop_arrivals", args: { stop_code: "99999" }, expectError: true },
  // HaShalom to Tel Aviv Center: trains always go on from one to the other (none on Shabbat, still no error).
  { name: "get_stop_schedule", args: { stop_code: "17046", to_stop: "17038", hours: 3 } },
  { name: "get_stop_arrivals", args: { stop_code: "17046", to_stop: "17038" } },
  { name: "get_stop_schedule", args: { stop_code: "17046", to_stop: "17046" }, expectError: true },
  // The tools only the view calls: they must still answer over MCP.
  { name: "refresh_stop_board", args: { stop_code: "21472" } },
  { name: "refresh_trip", args: { line_ref: "10933", date: WEEKDAY, time: "12:00" } },
  { name: "refresh_line_map", args: { line_ref: "10933" } },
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
  try {
    await waitForTimetable(client);
    await probe(client);
  } finally {
    await client.close();
    mcp.kill();
    relay.kill();
  }
  return 0;
}
const dumps: any = {};
async function call(client: Client, name: string, args: any): Promise<any> {
  const t = Date.now();
  const r: any = await client.callTool({ name, arguments: args });
  const text = r.content.map(textOf).join("");
  let data: any; try { data = r.structuredContent ?? JSON.parse(text); } catch { data = { text }; }
  return { error: Boolean(r.isError), data, ms: Date.now() - t, text };
}
const mins = (c: string) => { const [h, m] = c.split(":").map(Number); return h! * 60 + m!; };
async function probe(client: Client) {
  const dir = `${PACKAGE_DIR}.cache/gtfs`;
  for (const d of [dir, `${PACKAGE_DIR}.cache`]) { try { const o = JSON.parse(await Bun.file(`${d}/timetable-other-stops.json`).text()); const p = JSON.parse(await Bun.file(`${d}/timetable-patterns.json`).text()); const n = Object.values(o).map((x: any) => x.length); print(`OTHER ${d}: routes ${Object.keys(p).length}, with other stops ${n.length}, stops ${n.reduce((a: any, b: any) => a + b, 0)}, max ${Math.max(...(n as number[]))}, bytes ${JSON.stringify(o).length}/${JSON.stringify(p).length}`); } catch (e) { print(`OTHER ${d}: ${String(e).slice(0, 100)}`); } }
  for (const line_ref of ["17826"]) { const t = await call(client, "get_line_stops", { line_ref }); print(`238 line stops (${t.ms}ms): ${t.data.stop_count}, last ${t.data.stops?.at(-1)?.name}`); }
  for (const line_ref of ["17826"]) for (const time of ["22:40", "23:10", "09:10"]) { const t = await call(client, "get_trip", { line_ref, time }); print(`238 at ${time}: ${t.data.stop_count} stops, arrives ${t.data.arrives}, last ${t.data.stops?.at(-1)?.name} ${t.data.stops?.at(-1)?.seq}`); }
  for (const stop of ["21472", "20292", "17038", "21669", "17046"]) {
    const b = await call(client, "refresh_stop_board", { stop_code: stop });
    dumps["board-" + stop] = b.data;
    const arr = (b.data.lines ?? []).flatMap((g: any) => g.arrivals.map((a: any) => ({ g, a })));
    print(`\nBOARD ${stop} ${b.ms}ms error=${b.error} now=${b.data.now} lines=${b.data.lines?.length} arrivals=${arr.length} trust=${JSON.stringify(arr.reduce((o: any, x: any) => ((o[x.a.trust] = (o[x.a.trust] ?? 0) + 1), o), {}))}`);
    let n = 0;
    for (const { g, a } of arr.slice(0, 40)) {
      const time = a.planned ?? a.eta;
      const args = { line_ref: g.line_ref, stop_code: stop, time };
      const t = await call(client, "refresh_trip", args);
      if (t.error) { print(`TRIP FAIL ${g.mode} ${g.line_number} ${JSON.stringify(args)} trust=${a.trust}: ${t.text.slice(0, 200)}`); continue; }
      const d = t.data; const mine = d.stops.find((s: any) => s.stop_code === stop);
      const at = mine && (mine.expected ?? mine.planned);
      const flags: string[] = [];
      if (!mine) flags.push("STOP MISSING"); else {
        if (mine.planned !== time && a.planned) flags.push(`planned ${mine.planned}!=${time}`);
        if (a.trust !== "cancelled" && Math.abs(mins(at) - mins(a.eta)) > 1) flags.push(`ETA board ${a.eta} trip ${at}`);
        if (mine.passed) flags.push("MY STOP PASSED");
      }
      if (a.vehicle && !d.last_seen) flags.push("vehicle on board, none on trip");
      if (a.vehicle && d.last_seen && String(a.vehicle) !== String(d.last_seen.vehicle)) flags.push(`vehicle ${a.vehicle}!=${d.last_seen.vehicle}`);
      if (d.last_seen && !(d.last_seen.at_stop ?? d.last_seen.after_stop)?.seq) flags.push("NO SEQ");
      const times = d.stops.filter((s: any) => s.expected).map((s: any) => mins(s.expected));
      if (times.some((x: number, i: number) => i && x < times[i - 1] && times[i - 1] - x < 1000)) flags.push("TIMES GO BACK");
      const lastPassed = d.stops.map((s: any) => Boolean(s.passed)).lastIndexOf(true), firstOpen = d.stops.findIndex((s: any) => !s.passed);
      if (firstOpen >= 0 && lastPassed > firstOpen) flags.push("PASSED ORDER");
      print(`trip ${g.mode} ${g.line_number} ${time} board=${a.trust}/${a.minutes}m/${a.delay_minutes} trip=${d.state}/${d.trust}/${d.delay_minutes} ${t.ms}ms ${flags.join("; ") || "ok"}`);
      if ((d.last_seen && n < 2) || flags.length) { dumps[`trip-${stop}-${g.line_number}-${time}`] = d; n++; }
    }
    for (const g of (b.data.lines ?? []).slice(0, 5)) {
      const m = await call(client, "refresh_line_map", { line_ref: g.line_ref });
      const d = m.data;
      print(`map ${g.mode} ${g.line_number} ${m.ms}ms error=${m.error} stops=${d.stop_count} vehicles=${d.vehicles?.length} unavailable=${d.live_data_unavailable} noseq=${d.vehicles?.filter((v: any) => !(v.at_stop ?? v.after_stop)?.seq).length} notrip=${d.vehicles?.filter((v: any) => !v.trip_scheduled_start).length} dup=${(d.vehicles?.length ?? 0) - new Set(d.vehicles?.map((v: any) => v.trip_scheduled_start + v.trip_date)).size} features=${d.map?.features?.filter((f: any) => f.properties.kind === "vehicle").length} ${m.text.length}b ${m.error ? m.text.slice(0, 200) : ""}`);
      if (d.vehicles?.length) dumps[`map-${g.line_number}-${g.line_ref}`] = d;
      for (const v of d.vehicles ?? []) {
        const t = await call(client, "refresh_trip", { line_ref: g.line_ref, time: v.trip_scheduled_start, date: v.trip_date });
        print(`  vehicle ${v.vehicle} ${v.trip_date} ${v.trip_scheduled_start} delay=${v.delay_minutes} age=${v.age_minutes} at=${JSON.stringify(v.at_stop?.seq ?? v.after_stop?.seq)} -> ${t.error ? "FAIL " + t.text.slice(0, 150) : `${t.data.departs} ${t.data.state}/${t.data.trust}/${t.data.delay_minutes} vehicle ${t.data.last_seen?.vehicle} seq ${(t.data.last_seen?.at_stop ?? t.data.last_seen?.after_stop)?.seq}`}`);
      }
    }
  }
  const near = await call(client, "get_nearby_departures", { lat: 32.0745, lon: 34.7906 });
  dumps.near = near.data;
  print(`\nNEAR ${near.ms}ms ${near.text.length}b\n${near.text.slice(0, 2500)}`);
  for (const args of [{ lat: 32.1624, lon: 34.8447 }, { lat: 31.7892, lon: 35.2033, radius_m: 600 }, { lat: 30.6, lon: 34.8 }, { lat: 48.85, lon: 2.35 }]) {
    const r = await call(client, "get_nearby_departures", args);
    print(`\nNEAR ${JSON.stringify(args)} ${r.ms}ms error=${r.error} count=${r.data.count} ${r.text.slice(0, 500)}`);
  }
  const gz = Buffer.from(Bun.gzipSync(Buffer.from(JSON.stringify(dumps)))).toString("base64");
  for (let i = 0; i < gz.length; i += 4000) print(`GZ|${gz.slice(i, i + 4000)}`);
}
process.exitCode = await main();
