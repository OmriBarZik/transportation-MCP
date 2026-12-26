import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { clockTime, lineRef, serviceDate, stopCode, toStop } from "./shared.ts";

/** `get_stop_schedule`: planned departures at a stop. */
export const getStopSchedule = defineTool({
  name: "get_stop_schedule",
  title: "Planned timetable at a stop",
  description:
    "PLANNED (scheduled) departures at a stop from the official MOT GTFS timetable, for now or any date/time. Use for future trips, or to compare with live data. After you answer in text, call show_stop_view ONCE, as the last step, with the same stop_code (and line, date, from_time), so clients that can show it draw the stop's board.",
  input: type({
    stop_code: stopCode,
    "line?": documented({
      schema: type("string <= 200"),
      description: "Only this public line number.",
    }),
    "line_ref?": lineRef,
    "to_stop?": toStop,
    "date?": serviceDate,
    "from_time?": clockTime(
      "Start time HH:MM Israel time (default: now for today, 00:00 otherwise).",
    ),
    "hours?": documented({
      schema: type("0.25 <= number <= 24"),
      description: "Window length in hours (default 2).",
    }),
    "limit?": documented({
      schema: type("1 <= number.integer <= 500"),
      description: "Max departures (default 30).",
    }),
  }),
  run: async ({ service, args }) => await service.getStopSchedule(args),
});
