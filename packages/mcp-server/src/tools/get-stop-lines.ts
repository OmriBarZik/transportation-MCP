import { READ_ONLY, dateSchema, stopCodeSchema, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `get_stop_lines`: lines serving a stop on a date. */
export function registerGetStopLines(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_stop_lines",
    {
      title: "Lines serving a stop",
      description:
        "All lines that stop at a stop on a date, with destination, operator, number of trips and first/last times.",
      inputSchema: { stop_code: stopCodeSchema, date: dateSchema },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.getStopLines(args)),
  );
}
