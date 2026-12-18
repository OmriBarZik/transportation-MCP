import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readConfig } from "../src/config.ts";
import { createServer } from "../src/server.ts";
import { TransitService } from "../src/service.ts";
import { GtfsStatic } from "../src/sources/gtfs-static.ts";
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
  server = createServer(new TransitService(readConfig({}), { gtfs }));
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
  expect(tools).toHaveLength(11);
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
  expect(resources.map((resource) => resource.uri)).toEqual(["israel-transit://data-sources"]);
  const { contents } = await client.readResource({ uri: "israel-transit://data-sources" });
  expect(JSON.stringify(contents)).toContain("Israeli public transport data sources");
});
