import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { lineRef } from "./shared.ts";

/** `get_line_vehicles`: recent vehicle positions on a line. */
export const getLineVehicles = defineTool({
  name: "get_line_vehicles",
  title: "Vehicle positions on a line",
  description:
    "Recent GPS positions of all vehicles currently running on a line (from SIRI, via the Open Bus archive; typically a few minutes delayed). Shows how far along each trip is.",
  input: type({
    line_ref: lineRef,
    "minutes_back?": documented({
      schema: type("1 <= number.integer <= 120"),
      description: "How far back to look for positions (default 20).",
    }),
  }),
  run: async ({ service, args }) => await service.getLineVehicles(args),
});
