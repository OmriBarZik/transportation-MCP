import { defineTool } from "./tool.ts";
import { routesRefreshInput, routesView } from "./routes-view.ts";

/**
 * `refresh_routes`: the routes view's own refresh. Only the view calls it
 * (MCP Apps visibility "app"), so hosts leave it out of the model's tools.
 */
export const refreshRoutes = defineTool({
  name: "refresh_routes",
  title: "Refresh the routes",
  description:
    "Used only by the routes view to update itself. Do not call it: use get_route_times for times along routes, and show_routes to show them.",
  view: true,
  appOnly: true,
  input: routesRefreshInput,
  run: routesView,
});
