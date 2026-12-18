import { z } from "zod";
import { READ_ONLY, lineRefSchema, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `get_line_vehicles`: recent vehicle positions on a line. */
export function registerGetLineVehicles(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_line_vehicles",
    {
      title: "Vehicle positions on a line",
      description:
        "Recent GPS positions of all vehicles currently running on a line (from SIRI, via the Open Bus archive; typically a few minutes delayed). Shows how far along each trip is.",
      inputSchema: {
        line_ref: lineRefSchema,
        minutes_back: z
          .number()
          .int()
          .min(1)
          .max(120)
          .optional()
          .describe("How far back to look for positions (default 20)."),
      },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.getLineVehicles(args)),
  );
}
