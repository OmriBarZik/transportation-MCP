import { type } from "arktype";
import { defineTool } from "./tool.ts";
import { lineRef, serviceDate, viewLanguage } from "./shared.ts";

/** `show_line_map`: a line's stops drawn on a map. Only when the user asks to see it. */
export const showLineMap = defineTool({
  name: "show_line_map",
  title: "Show a line on a map",
  description:
    "Shows a line's route and stops on a map, in clients that support it. Call this ONLY when the user explicitly asks to see a map or the route of a line. To answer a question about a line (where it stops, whether it goes from A to B), use get_line_stops instead; its text answer is enough.",
  view: true,
  input: type({
    line_ref: lineRef,
    "date?": serviceDate,
    "language?": viewLanguage,
  }),
  run: async ({ service, args }) => ({
    ...(await service.getLineStops({ line_ref: args.line_ref, date: args.date })),
    view_language: args.language,
  }),
});
