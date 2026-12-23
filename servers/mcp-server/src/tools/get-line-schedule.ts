import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { clockTime, lineRef, serviceDate, stopCode } from "./shared.ts";

/** `get_line_schedule`: all planned departures of a line. */
export const getLineSchedule = defineTool({
  name: "get_line_schedule",
  title: "Line timetable",
  description:
    "All planned departure times of a line on a date — from its first stop by default, or the passing times at a given stop_code.",
  input: type({
    line_ref: lineRef,
    "date?": serviceDate,
    "stop_code?": stopCode,
    "from_time?": clockTime("HH:MM, default 00:00"),
    "hours?": documented({
      schema: type("0.25 <= number <= 28"),
      description: "Window length in hours (default whole service day).",
    }),
  }),
  run: async ({ service, args }) => await service.getLineSchedule(args),
});
