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

/** Register `get_stop_schedule`: planned departures at a stop. */
export function registerGetStopSchedule(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_stop_schedule",
    {
      title: "Planned timetable at a stop",
      description:
        "PLANNED (scheduled) departures at a stop from the official MOT GTFS timetable, for now or any date/time. Use for future trips, or to compare with live data.",
      inputSchema: {
        stop_code: stopCodeSchema,
        line: z.string().optional().describe("Only this public line number."),
        line_ref: lineRefSchema.optional(),
        date: dateSchema,
        from_time: fromTimeSchema
          .optional()
          .describe("Start time HH:MM Israel time (default: now for today, 00:00 otherwise)."),
        hours: z
          .number()
          .min(0.25)
          .max(24)
          .optional()
          .describe("Window length in hours (default 2)."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe("Max departures (default 100)."),
      },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.getStopSchedule(args)),
  );
}
