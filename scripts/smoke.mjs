// Live smoke test: spawns the built server over stdio and calls each tool.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "smoke", version: "0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: process.env, stderr: "inherit" }));

const show = (process.env.SHOW ?? "1500") | 0;
async function call(name, args) {
  const t = Date.now();
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  console.log(`\n### ${name} ${JSON.stringify(args)} — ${Date.now() - t}ms${r.isError ? " ERROR" : ""}`);
  console.log(text.slice(0, show));
  return r.isError ? null : JSON.parse(text);
}

console.log((await client.listTools()).tools.map((t) => t.name).join(", "));
await call("get_data_sources_status", {});
await call("search_stops", { query: "עזריאלי", city: "תל אביב", limit: 5 });
await call("search_stops", { query: "Azrieli", limit: 3 });
await call("search_stops", { lat: 32.0745, lon: 34.7906, radius_m: 200, limit: 5 });
await call("get_stop_arrivals", { stop_code: "21472", line: "347" });
await call("get_stop_arrivals", { stop_code: "21472", max_minutes: 15, limit_per_line: 2 });
await call("get_stop_arrivals", { stop_code: "17038", max_minutes: 30 });
await call("get_stop_schedule", { stop_code: "21472", line: "347", hours: 3 });
await call("get_stop_lines", { stop_code: "21472" });
const lines = await call("search_lines", { line_number: "347", text: "רעננה" });
const ref = lines?.lines?.[0]?.line_ref ?? "10933";
await call("get_line_stops", { line_ref: ref });
await call("get_line_schedule", { line_ref: ref });
await call("get_line_vehicles", { line_ref: ref });
await call("get_stop", { stop_code: "21472", include_lines: false });
await call("list_operators", {});
await call("get_stop_arrivals", { stop_code: "99999" });
await call("search_lines", { line_number: "1", mode: "light_rail" });
await client.close();
