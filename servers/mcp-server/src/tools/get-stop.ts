import { z } from "zod";
import { READ_ONLY, dateSchema, stopCodeSchema, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `get_stop`: details, nearby stops and lines of one stop. */
export function registerGetStop(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_stop",
    {
      title: "Stop details",
      description:
        "Details of one stop: name, address, coordinates, nearby stops (e.g. the stop across the street), and all lines that serve it on a date with first/last times.",
      inputSchema: {
        stop_code: stopCodeSchema,
        include_lines: z
          .boolean()
          .optional()
          .describe("Include the lines serving this stop (default true)."),
        date: dateSchema,
      },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.getStop(args)),
  );
}
