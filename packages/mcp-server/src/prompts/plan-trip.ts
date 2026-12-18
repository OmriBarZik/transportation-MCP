import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Register the `plan-trip` prompt: guide the model to plan a trip with the raw tools. */
export function registerPlanTripPrompt(server: McpServer): void {
  server.registerPrompt(
    "plan-trip",
    {
      title: "Plan a trip with live data",
      description:
        "Guide the model to plan a public-transport trip between two places using the raw tools.",
      argsSchema: {
        from: z.string().describe("Origin (place, address, or stop)"),
        to: z.string().describe("Destination"),
        when: z.string().optional().describe("Departure time (default: now)"),
      },
    },
    ({ from, to, when }) => {
      const departure = when ? ` departing ${when}` : " leaving now";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Plan a public transport trip in Israel from "${from}" to "${to}"${departure}.\n\nApproach: (1) search_stops near the origin and destination; (2) get_stop_lines for candidate origin stops and destination stops and look for common line_refs; (3) confirm direction/order with get_line_stops; (4) if there's no direct line, look for a transfer stop shared by lines from each side; (5) use get_stop_arrivals for live departure times (or get_stop_schedule for future times) and the minutes_from_start in get_line_stops to estimate arrival. Present 1–3 options with walking, waiting, ride time and transfers.`,
            },
          },
        ],
      };
    },
  );
}
