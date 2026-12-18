import { z } from "zod";
import { READ_ONLY, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `search_stops`: find stop codes by name, city or coordinates. */
export function registerSearchStops(server: McpServer, service: TransitService): void {
  server.registerTool(
    "search_stops",
    {
      title: "Search stops & stations",
      description:
        "Find bus stops, train stations and light-rail stations in Israel by name (Hebrew or English, e.g. 'עזריאלי' / 'Azrieli'), street, city, or by proximity to coordinates. Returns stop_code values used by every other tool. Tip: names are usually '<street>/<cross street>' or '<landmark>/<street>'.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Free text: stop name, landmark, street, or a stop code."),
        city: z
          .string()
          .optional()
          .describe("Filter by city, Hebrew or English (e.g. 'תל אביב', 'Haifa')."),
        lat: z.number().min(29).max(34).optional().describe("Latitude for proximity search."),
        lon: z.number().min(34).max(36).optional().describe("Longitude for proximity search."),
        radius_m: z
          .number()
          .positive()
          .max(5000)
          .optional()
          .describe(
            "Radius in metres for proximity search (default 500, or 2000 when combined with query).",
          ),
        limit: z.number().int().min(1).max(100).optional().describe("Max results (default 15)."),
      },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.searchStops(args)),
  );
}
