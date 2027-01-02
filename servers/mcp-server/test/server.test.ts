import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readConfig } from "../src/config.ts";
import { createServer } from "../src/server.ts";
import { TransitService } from "../src/service.ts";
import { GtfsStatic } from "../src/sources/gtfs-static.ts";
import { defineTool } from "../src/tools/tool.ts";
import { type } from "arktype";
import { fixtureFiles } from "./fixtures/gtfs.ts";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";

let client: Client;
let server: Server;

/** The text of a tool result's first content block ("" if it is not text). */
function firstText(content: unknown): string {
  if (!Array.isArray(content)) {
    return "";
  }
  const blocks: unknown[] = content;
  const [block] = blocks;
  if (typeof block === "object" && block !== null && "text" in block) {
    return typeof block.text === "string" ? block.text : "";
  }
  return "";
}

beforeAll(async () => {
  const gtfs = new GtfsStatic({ url: "", maxAgeHours: 24 });
  gtfs.ingest(fixtureFiles);
  gtfs.loadedAt = new Date();
  server = createServer({ service: new TransitService({ config: readConfig({}), gtfs }) });
  client = new Client({ name: "test", version: "0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterAll(async () => {
  await client.close();
  await server.close();
});

test("server lists every tool with an arktype-generated JSON Schema", async () => {
  const { tools } = await client.listTools();
  expect(tools).toHaveLength(21);
  const arrivals = tools.find((tool) => tool.name === "get_stop_arrivals");
  expect(arrivals?.inputSchema).toMatchObject({
    type: "object",
    required: ["stop_code"],
    properties: {
      stop_code: { type: "string", pattern: "^\\d{1,6}$" },
      max_minutes: { type: "integer", minimum: 1, maximum: 180 },
    },
  });
  expect(arrivals?.inputSchema).not.toHaveProperty("$schema");
  expect(arrivals?.annotations?.readOnlyHint).toBe(true);
});

test("server returns invalid arguments as a tool error the model can read", async () => {
  const result = await client.callTool({ name: "get_stop", arguments: { stop_code: "abc" } });
  expect(result.isError).toBe(true);
  expect(firstText(result.content)).toMatch(/stop_code must be the numeric code on the stop sign/);
});

test("server calls a tool with validated arguments", async () => {
  const result = await client.callTool({
    name: "get_stop",
    arguments: { stop_code: "21472", include_lines: false },
  });
  expect(result.isError).toBeFalsy();
  expect(firstText(result.content)).toContain("Azrieli Mall/Menahem Begin Road");
});

test("server rejects an unknown tool", async () => {
  let failure: unknown;
  try {
    await client.callTool({ name: "no_such_tool", arguments: {} });
  } catch (error) {
    failure = error;
  }
  expect(String(failure)).toMatch(/Unknown tool: no_such_tool/);
});

test("server lists prompts with their arguments and renders them", async () => {
  const { prompts } = await client.listPrompts();
  expect(prompts.map((prompt) => prompt.name)).toEqual(["when-is-my-bus", "plan-trip"]);
  expect(prompts[0]?.arguments).toContainEqual({
    name: "stop",
    description: "Stop name, landmark or stop code",
    required: true,
  });
  const prompt = await client.getPrompt({
    name: "when-is-my-bus",
    arguments: { stop: "Azrieli", line: "5" },
  });
  const [message] = prompt.messages;
  expect(message?.content).toMatchObject({ type: "text" });
  expect(JSON.stringify(message?.content)).toContain('get_stop_arrivals with line=\\"5\\"');
});

test("server serves the data-sources resource", async () => {
  const { resources } = await client.listResources();
  expect(resources.map((resource) => resource.uri)).toEqual([
    "israel-transit://data-sources",
    "ui://israel-transit/transit-view.html",
  ]);
  const { contents } = await client.readResource({ uri: "israel-transit://data-sources" });
  expect(JSON.stringify(contents)).toContain("Israeli public transport data sources");
});

test("server shows the view only through the show_* tools, never from a data tool", async () => {
  const { tools } = await client.listTools();
  const withView = tools.filter(
    ({ _meta: meta }) =>
      (typeof meta?.ui === "object" && meta.ui !== null && "resourceUri" in meta.ui) ||
      meta?.["openai/outputTemplate"] !== undefined,
  );
  // No tool that answers a question carries the view (MCP Apps or Codex/ChatGPT).
  expect(withView.map((tool) => tool.name).toSorted()).toEqual([
    "show_line_map",
    "show_routes",
    "show_stop_view",
  ]);
  // The stop board and the routes come once, after the text answer; the map only when asked for.
  expect(
    Object.fromEntries(
      withView.map((tool) => [tool.name, tool.description?.includes("ONCE, as the LAST step")]),
    ),
  ).toEqual({ show_line_map: false, show_routes: true, show_stop_view: true });
  expect(tools.find((tool) => tool.name === "show_line_map")?.description).toContain(
    "ONLY when the user explicitly asks",
  );
  const stopView = tools.find((tool) => tool.name === "show_stop_view");
  expect(stopView).toMatchObject({
    _meta: {
      ui: { resourceUri: "ui://israel-transit/transit-view.html" },
      "openai/outputTemplate": "ui://israel-transit/transit-view.html",
    },
  });
});

test("server offers the view's own refreshes to the view only, never to the model", async () => {
  const { tools } = await client.listTools();
  const appOnly = tools.filter(({ _meta: meta }) =>
    JSON.stringify({ ui: meta?.ui }).includes('"app"'),
  );
  expect(appOnly.map(({ name, _meta: meta }) => ({ name, meta }))).toEqual([
    { name: "refresh_stop_board", meta: { ui: { visibility: ["app"] } } },
    { name: "refresh_trip", meta: { ui: { visibility: ["app"] } } },
    { name: "refresh_line_map", meta: { ui: { visibility: ["app"] } } },
    { name: "refresh_routes", meta: { ui: { visibility: ["app"] } } },
  ]);
  expect(appOnly.filter((tool) => !tool.description?.includes("Do not call it"))).toEqual([]);
});

test.each(["get_stop_arrivals", "get_stop_schedule"])(
  "server's %s tells the model to show the stop's board once, after its text answer",
  async (name) => {
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === name)?.description).toContain(
      "call show_stop_view ONCE, as the last step",
    );
  },
);

test("server serves the view as a self-contained MCP Apps resource that declares its tile domain", async () => {
  const { resources } = await client.listResources();
  const listed = resources.find((resource) => resource.uri.startsWith("ui://"));
  expect(listed?.mimeType).toBe("text/html;profile=mcp-app");
  const { contents } = await client.readResource({ uri: "ui://israel-transit/transit-view.html" });
  const [view] = contents;
  expect(view).toMatchObject({
    mimeType: "text/html;profile=mcp-app",
    _meta: {
      ui: { prefersBorder: true, csp: { resourceDomains: ["https://tile.openstreetmap.org"] } },
    },
  });
  const html = "text" in view && typeof view.text === "string" ? view.text : "";
  expect(html.toLowerCase().startsWith("<!doctype html>")).toBe(true);
  expect(html).toContain("`ui/initialize`");
  expect(html).toContain("`ui/notifications/tool-result`");
  // No outside scripts or styles; the only outside requests are map tiles, from the declared domain.
  expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)=["']https?:/);
  expect(html).toContain("https://tile.openstreetmap.org");
  expect(html).toContain("© OpenStreetMap contributors");
  expect(html).toContain("Show all (");
  // A guard against the page growing by accident, not a host limit: hosts read it once per
  // conversation. Two languages, and a blank template for each of the six screens (the board, a
  // trip, a line's map, the full screen, routes and one of them), which are alike and so compress to little; no images.
  expect(html.length).toBeLessThan(116 * 1024);
});

test("defineTool keeps the text result of a view tool and adds structured data with a GeoJSON map", async () => {
  const stop = { stop_code: "21472", name: "קניון עזריאלי", lat: 32.074584, lon: 34.790607 };
  const tool = defineTool({
    name: "view_tool",
    title: "View tool",
    description: "A tool with the view.",
    view: true,
    input: type({}),
    run: async () => await Promise.resolve({ stop, count: 0 }),
  });
  const result = await tool.call({
    service: new TransitService({ config: readConfig({}), platforms: null }),
    args: {},
  });
  const text: unknown = JSON.parse(firstText(result.content));
  const data = typeof text === "object" && text !== null ? text : {};
  const structured: unknown = result.structuredContent;
  // The same data as the text, plus the map.
  expect(Object.keys(structured ?? {})).toEqual([...Object.keys(data), "map"]);
  expect(structured).toMatchObject({
    ...data,
    map: {
      type: "FeatureCollection",
      bbox: [34.79061, 32.07458, 34.79061, 32.07458],
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [34.79061, 32.07458] },
          properties: { kind: "stop", stop_code: "21472", focus: true },
        },
      ],
    },
  });
  // Tools without the view return text only.
  const plain = await client.callTool({
    name: "get_stop",
    arguments: { stop_code: "21472", include_lines: false },
  });
  expect(plain.structuredContent).toBeUndefined();
});

test("server counts each call of a known tool by name only", async () => {
  const counted: unknown[] = [];
  const counting = createServer({
    service: new TransitService({
      config: readConfig({}),
      gtfs: new GtfsStatic({ url: "", maxAgeHours: 24 }),
    }),
    toolCalls: { add: (attributes) => void counted.push(attributes), addAmount: () => undefined },
  });
  const caller = new Client({ name: "test", version: "0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([counting.connect(serverTransport), caller.connect(clientTransport)]);

  await caller.callTool({ name: "get_stop_arrivals", arguments: { stop_code: "not a code" } });
  let refused = false;
  try {
    await caller.callTool({ name: "no_such_tool", arguments: {} });
  } catch {
    refused = true;
  }

  expect(refused).toBe(true);
  expect(counted).toEqual([{ tool: "get_stop_arrivals" }]);
  await caller.close();
  await counting.close();
});
