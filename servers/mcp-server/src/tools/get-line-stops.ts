import { type } from "arktype";
import { defineTool } from "./tool.ts";
import { lineRef, serviceDate } from "./shared.ts";

/** `get_line_stops`: ordered stops of one line direction. */
export const getLineStops = defineTool({
  name: "get_line_stops",
  title: "Stops of a line",
  description:
    "Ordered list of stops of a line (one direction), with planned minutes from the first stop. Use it to check whether a line goes from stop A to stop B (A must come before B) and to estimate ride time.",
  view: true,
  input: type({
    line_ref: lineRef,
    "date?": serviceDate,
  }),
  run: async (service, args) => await service.getLineStops(args),
});
