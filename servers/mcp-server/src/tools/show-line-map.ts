import { defineTool } from "./tool.ts";
import { lineMap, lineMapInput } from "./line-map.ts";

/** `show_line_map`: a line's stops drawn on a map, with its vehicles. Only when the user asks to see it. */
export const showLineMap = defineTool({
  name: "show_line_map",
  title: "Show a line on a map",
  description:
    "Shows a line's route, its stops and where its vehicles are now on a map, in clients that support it. Call this ONLY when the user explicitly asks to see a map or the route of a line. To answer a question about a line (where it stops, whether it goes from A to B), use get_line_stops instead, and get_line_vehicles for where its vehicles are; their text answers are enough.",
  view: true,
  input: lineMapInput,
  run: lineMap,
});
