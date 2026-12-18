import { READ_ONLY, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `list_operators`: all operators in the MOT feed. */
export function registerListOperators(server: McpServer, service: TransitService): void {
  server.registerTool(
    "list_operators",
    {
      title: "List operators",
      description:
        "All public transport operators (agencies) in the MOT feed: Egged, Dan, Metropoline, Israel Railways, light rail operators, etc.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    toolHandler(async () => await service.listOperators()),
  );
}
