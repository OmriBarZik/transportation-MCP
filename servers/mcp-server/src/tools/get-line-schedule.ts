import { z } from "zod";
import {
  READ_ONLY,
  dateSchema,
  fromTimeSchema,
  lineRefSchema,
  stopCodeSchema,
  toolHandler,
} from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `get_line_schedule`: all planned departures of a line. */
export function registerGetLineSchedule(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_line_schedule",
    {
      title: "Line timetable",
      description:
        "All planned departure times of a line on a date — from its first stop by default, or the passing times at a given stop_code.",
      inputSchema: {
        line_ref: lineRefSchema,
        date: dateSchema,
        stop_code: stopCodeSchema.optional(),
        from_time: fromTimeSchema.optional().describe("HH:MM, default 00:00"),
        hours: z
          .number()
          .min(0.25)
          .max(28)
          .optional()
          .describe("Window length in hours (default whole service day)."),
      },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.getLineSchedule(args)),
  );
}
