import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { PROMPTS } from "./prompts/index.ts";
import { DATA_SOURCES_MD, DATA_SOURCES_RESOURCE } from "./resources/data-sources.ts";
import { TOOLS } from "./tools/index.ts";
import { TRANSIT_VIEW_URI, readTransitView, transitViewResource } from "./ui/view.ts";
import type { Counter } from "@transit/metrics";
import type { CreateToolCallCounterProps, CreateServerProps } from "./server.types.ts";

export const SERVER_NAME = "israel-transit";
export const SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `Live and planned Israeli public transport data (buses, Israel Railways trains, light rail, share taxis) from the official Ministry of Transport feeds — the same sources used by Moovit, HopOn, Google Maps and Waze.

Typical flow:
1. search_stops — find a stop_code by name (Hebrew or English), city, or coordinates. The stop_code is the 5-digit number shown on the physical stop sign.
2. get_stop_arrivals — LIVE ETAs at that stop (all lines, or filter with line="347"). This is what "when does the bus come" means.
3. get_nearby_departures — "what leaves near me now": give the user's coordinates (or a place's, from search_stops) and get each line at its nearest stop, live.
4. get_stop_schedule / get_line_schedule — PLANNED timetable (any date), useful for future trips or when no live data.
5. search_lines → get_line_stops — the ordered stops of a line (to know where to get off). To ask whether anything goes from stop A to stop B, and when it gets there, call get_stop_arrivals or get_stop_schedule at A with to_stop=B: one call, no route planning.
6. get_trip — one run of a line: where it is now, how late, and when it reaches each stop ("where is the 07:42 train?", "when does this bus get to Haifa?"). Name it by line_ref and its planned time at a stop.
7. get_line_vehicles — recent positions of all vehicles on a line.
8. get_route_times — a trip with a change, or several ways to compare: you plan each way as walks and rides between stops, and it puts live times on them and says whether each change works.

Views: when the user asks for a stop's timetable or when a bus or train comes there (live or planned), answer in text first (get_stop_arrivals / get_stop_schedule), then call show_stop_view ONCE, as the last step, for the main stop of the answer, with the same stop_code, line, date and from_time, and the user's language. When the user asks how to get somewhere or which way is best, answer in text first (get_route_times), then call show_routes ONCE, as the last step, with the same ways, your pick and the reason for it. Never call a view twice in one answer, never instead of the text, and not for other questions. Call show_line_map only when the user asks to see a line's route or map.

Notes: All times are Israel local time (Asia/Jerusalem). A "line number" (e.g. 5) exists in many cities and operators; a line_ref identifies one specific route+direction. Service is reduced on Friday afternoon/Saturday (Shabbat) and holidays. Trains appear as operator "רכבת ישראל"; their line_number is the train number. This server does not compute routes — plan trips yourself with these tools, and tell the user that the route is your suggestion and the times are from live data.`;

const TOOLS_BY_NAME = new Map(TOOLS.map((tool) => [tool.listing.name, tool]));
const PROMPTS_BY_NAME = new Map(PROMPTS.map((prompt) => [prompt.listing.name, prompt]));

/**
 * Counts tool calls by tool name, and nothing else about them: who called and
 * with what arguments is never recorded.
 */
export function createToolCallCounter({ metrics, service }: CreateToolCallCounterProps): Counter {
  return metrics.counter({
    name: "tool.calls",
    description: "MCP tool calls",
    series: TOOLS.filter((tool) => tool.enabled(service)).map((tool) => ({
      tool: tool.listing.name,
    })),
  });
}

/**
 * Build an MCP server with every tool, prompt and resource. It uses the SDK's
 * low-level `Server` and our own registry (src/tools, src/prompts) so that
 * schemas are arktype and their JSON Schema, with no zod in this package.
 */
export function createServer({ service, toolCalls }: CreateServerProps): Server {
  const { siteOrigin } = service.config;
  const server = new Server(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {}, prompts: {}, resources: {} }, instructions: INSTRUCTIONS },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: TOOLS.filter((tool) => tool.enabled(service)).map((tool) => tool.listing),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = TOOLS_BY_NAME.get(request.params.name);
    if (!tool?.enabled(service)) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`);
    }
    // Only for a tool that exists: an unknown name would be a new series each time.
    toolCalls?.add({ tool: tool.listing.name });
    return await tool.call({ service, args: request.params.arguments });
  });
  server.setRequestHandler(ListPromptsRequestSchema, () => ({
    prompts: PROMPTS.map((prompt) => prompt.listing),
  }));
  server.setRequestHandler(GetPromptRequestSchema, (request) => {
    const prompt = PROMPTS_BY_NAME.get(request.params.name);
    if (!prompt) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown prompt: ${request.params.name}`);
    }
    return prompt.get(request.params.arguments);
  });
  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: [DATA_SOURCES_RESOURCE, transitViewResource(siteOrigin)],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, (request) => {
    if (request.params.uri === TRANSIT_VIEW_URI) {
      return readTransitView(siteOrigin);
    }
    if (request.params.uri !== DATA_SOURCES_RESOURCE.uri) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown resource: ${request.params.uri}`);
    }
    return {
      contents: [
        { uri: DATA_SOURCES_RESOURCE.uri, mimeType: "text/markdown", text: DATA_SOURCES_MD },
      ],
    };
  });
  return server;
}
