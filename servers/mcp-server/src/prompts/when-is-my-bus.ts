import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Register the `when-is-my-bus` prompt. */
export function registerWhenIsMyBusPrompt(server: McpServer): void {
  server.registerPrompt(
    "when-is-my-bus",
    {
      title: "When is my bus?",
      description: "Find when a given line arrives at a stop (or all lines at a stop).",
      argsSchema: {
        stop: z.string().describe("Stop name, landmark or stop code"),
        line: z.string().optional().describe("Line number (optional)"),
        city: z.string().optional().describe("City (optional)"),
      },
    },
    ({ stop, line, city }) => {
      const where = city ? ` in ${city}` : "";
      const question = line
        ? `When does line ${line} arrive?`
        : "Which lines arrive soon, and when?";
      const preferred = line ? `line ${line}` : "many lines";
      const lineArgument = line ? ` with line="${line}"` : "";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `I'm at "${stop}"${where}. ${question}\n\nUse search_stops to resolve the stop (if several candidates, prefer ones served by ${preferred}; check get_stop_lines if unsure), then get_stop_arrivals${lineArgument}. If there is no live data, fall back to get_stop_schedule and say so.`,
            },
          },
        ],
      };
    },
  );
}
