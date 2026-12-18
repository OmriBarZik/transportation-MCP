import { z } from "zod";
import { READ_ONLY, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

const MODES = [
  "bus",
  "rail",
  "light_rail",
  "subway",
  "share_taxi",
  "cable_car",
  "demand_responsive",
  "ferry",
] as const;

/** Register `search_lines`: find line_refs by number, operator, text or mode. */
export function registerSearchLines(server: McpServer, service: TransitService): void {
  server.registerTool(
    "search_lines",
    {
      title: "Search lines",
      description:
        "Find lines (routes) by public number and/or operator and/or text in origin/destination (e.g. line_number='480', text='ירושלים'). Each direction/variant has its own line_ref. mode can be bus, rail, light_rail, share_taxi, cable_car.",
      inputSchema: {
        line_number: z
          .string()
          .optional()
          .describe("Public line number, e.g. '1', '480', or a train number."),
        operator: z
          .string()
          .optional()
          .describe("Operator name (Hebrew/English) or operator_id, e.g. 'Egged', 'דן', '3'."),
        text: z
          .string()
          .optional()
          .describe(
            "Words that must appear in origin/destination (city or stop), Hebrew or English.",
          ),
        mode: z.enum(MODES).optional(),
        limit: z.number().int().min(1).max(200).optional().describe("Max results (default 30)."),
      },
      annotations: READ_ONLY,
    },
    toolHandler(async (args) => await service.searchLines(args)),
  );
}
