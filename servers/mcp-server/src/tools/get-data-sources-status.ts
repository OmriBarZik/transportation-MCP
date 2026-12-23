import { type } from "arktype";
import { defineTool } from "./tool.ts";

/** `get_data_sources_status`: feed freshness and active real-time provider. */
export const getDataSourcesStatus = defineTool({
  name: "get_data_sources_status",
  title: "Data sources status",
  description:
    "Which upstream data sources this server uses, feed freshness, and which real-time provider is active.",
  input: type({}),
  run: async ({ service }) => await service.dataSourcesStatus(),
});
