import { READ_ONLY, dateSchema, lineRefSchema, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `get_line_stops`: ordered stops of one line direction. */
export function registerGetLineStops(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_line_stops",
    {
      title: "Stops of a line",
      description:
        "Ordered list of stops of a line (one direction), with planned minutes and km from the first stop. Use it to check whether a line goes from stop A to stop B (A must come before B) and to estimate ride time.",
      inputSchema: { line_ref: lineRefSchema, date: dateSchema },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.getLineStops(args)),
  );
}
