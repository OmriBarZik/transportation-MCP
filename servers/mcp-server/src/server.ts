import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerPlanTripPrompt } from "./prompts/plan-trip.ts";
import { registerWhenIsMyBusPrompt } from "./prompts/when-is-my-bus.ts";
import { registerDataSourcesResource } from "./resources/data-sources.ts";
import { registerTools } from "./tools/index.ts";
import type { TransitService } from "./service.ts";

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

/** Build an MCP server with every tool, resource and prompt registered. */
export function createServer(service: TransitService): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );
  registerTools(server, service);
  registerDataSourcesResource(server);
  registerWhenIsMyBusPrompt(server);
  registerPlanTripPrompt(server);
  return server;
}
