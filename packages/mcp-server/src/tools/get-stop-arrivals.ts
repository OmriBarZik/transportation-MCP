import { z } from "zod";
import { READ_ONLY, lineRefSchema, stopCodeSchema, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `get_stop_arrivals`: live SIRI ETAs at a stop. */
export function registerGetStopArrivals(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_stop_arrivals",
    {
      title: "Live arrivals at a stop",
      description:
        "REAL-TIME arrivals at a stop from the MOT SIRI feed (the live GPS-based ETAs shown in Moovit/HopOn/stop displays). Returns every approaching line grouped by line, with minutes until arrival, ETA, vehicle id and live vehicle position. Filter with `line` (public number, e.g. '347') or `line_ref` to answer 'when does line X arrive at stop Y'.",
      inputSchema: {
        stop_code: stopCodeSchema,
        line: z
          .string()
          .optional()
          .describe("Only this public line number (e.g. '5', '480', or a train number)."),
        line_ref: lineRefSchema.optional(),
        max_minutes: z
          .number()
          .int()
          .min(1)
          .max(180)
          .optional()
          .describe("Look-ahead window in minutes (default 60)."),
        limit_per_line: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("Max upcoming arrivals listed per line (default 4)."),
      },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.getStopArrivals(args)),
  );
}
