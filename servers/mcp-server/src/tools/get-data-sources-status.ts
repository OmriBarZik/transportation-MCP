import { READ_ONLY, toolHandler } from "./shared.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register `get_data_sources_status`: feed freshness and active real-time provider. */
export function registerGetDataSourcesStatus(server: McpServer, service: TransitService): void {
  server.registerTool(
    "get_data_sources_status",
    {
      title: "Data sources status",
      description:
        "Which upstream data sources this server uses, feed freshness, and which real-time provider is active.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    toolHandler(async () => await service.dataSourcesStatus()),
  );
}
