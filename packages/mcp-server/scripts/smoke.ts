import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

type ToolCall = { name: string; args: Record<string, unknown>; expectError?: boolean };

const RELAY_PORT = "3101";
const RELAY_URL = `http://127.0.0.1:${RELAY_PORT}`;
const PREVIEW_LENGTH = Number(process.env.SHOW ?? "800");
const PACKAGE_DIR = new URL("..", import.meta.url).pathname;
const RELAY_DIR = new URL("../../curlbus-relay/", import.meta.url).pathname;
const NODE_FLAGS = [
  "--use-env-proxy",
  "--permission",
  "--allow-net",
  "--allow-fs-read=.",
  "--allow-fs-read=../../node_modules",
];

const CALLS: ToolCall[] = [
  { name: "get_data_sources_status", args: {} },
  { name: "search_stops", args: { query: "עזריאלי", city: "תל אביב", limit: 5 } },
  { name: "search_stops", args: { query: "Azrieli", limit: 3 } },
  { name: "search_stops", args: { lat: 32.0745, lon: 34.7906, radius_m: 200, limit: 5 } },
  { name: "get_stop_arrivals", args: { stop_code: "21472", line: "347" } },
  { name: "get_stop_arrivals", args: { stop_code: "21472", max_minutes: 15, limit_per_line: 2 } },
  { name: "get_stop_schedule", args: { stop_code: "21472", line: "347", hours: 3 } },
  { name: "get_stop_lines", args: { stop_code: "21472" } },
  { name: "search_lines", args: { line_number: "347", text: "רעננה" } },
  { name: "get_line_stops", args: { line_ref: "10933" } },
  { name: "get_line_schedule", args: { line_ref: "10933" } },
  { name: "get_line_vehicles", args: { line_ref: "10933" } },
  { name: "get_stop", args: { stop_code: "21472", include_lines: false } },
  { name: "list_operators", args: {} },
  { name: "get_stop_arrivals", args: { stop_code: "99999" }, expectError: true },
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

/** Start the curlbus relay as its own process and wait until /health answers. */
async function startRelay() {
  const relay = spawn(process.execPath, [...NODE_FLAGS, "src/index.ts"], {
    cwd: RELAY_DIR,
    env: { ...process.env, RELAY_PORT },
    stdio: ["ignore", "inherit", "inherit"],
  });
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const health = await fetch(`${RELAY_URL}/health`);
      if (health.ok) {
        return relay;
      }
    } catch {
      // Not listening yet.
    }
    await sleep(100);
  }
  relay.kill();
  throw new Error("curlbus relay did not start");
}

/**
 * Live end-to-end check: starts the relay and the MCP server (both with the
 * production permission flags) and calls every tool against the real feeds.
 * Exits non-zero if any call fails unexpectedly, so CI can run it on a schedule.
 */
async function main(): Promise<number> {
  const relay = await startRelay();
  const client = new Client({ name: "smoke", version: "0" });
  const env = Object.fromEntries(
    Object.entries({ ...process.env, CURLBUS_RELAY_URL: RELAY_URL }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [...NODE_FLAGS, "--allow-fs-write=./.cache/*", "src/index.ts"],
      cwd: PACKAGE_DIR,
      env,
      stderr: "inherit",
    }),
  );
  let failures = 0;
  try {
    const { tools } = await client.listTools();
    print(`Tools: ${tools.map((tool) => tool.name).join(", ")}`);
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
    relay.kill();
  }
  print(`\n${CALLS.length - failures}/${CALLS.length} calls behaved as expected`);
  return failures ? 1 : 0;
}

process.exitCode = await main();
