import { defineTool } from "./tool.ts";
import { lineMap, lineMapInput } from "./line-map.ts";

/**
 * `refresh_line_map`: the line map of the view, opened from a trip and kept up
 * to date. Only the view calls it (MCP Apps visibility "app"), so hosts leave
 * it out of the model's tools and its calls are counted apart.
 */
export const refreshLineMap = defineTool({
  name: "refresh_line_map",
  title: "Refresh a line's map",
  description:
    "Used only by the view to show a line's map and keep its vehicles up to date. Do not call it: use get_line_stops for a line's stops, get_line_vehicles for its vehicles, and show_line_map to show a map.",
  view: true,
  appOnly: true,
  input: lineMapInput,
  run: lineMap,
});
