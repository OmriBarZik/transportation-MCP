import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { lineRef, stopCode, toStop } from "./shared.ts";

/** `get_stop_arrivals`: live SIRI ETAs at a stop. */
export const getStopArrivals = defineTool({
  name: "get_stop_arrivals",
  title: "Live arrivals at a stop",
  description:
    "REAL-TIME arrivals at a stop from the MOT SIRI feed (the live GPS-based ETAs shown in Moovit/HopOn/stop displays). Returns every approaching line grouped by line, with minutes until arrival, ETA, vehicle id and live vehicle position. Filter with `line` (public number, e.g. '347') or `line_ref` to answer 'when does line X arrive at stop Y'. When the live feed is down, ETAs are estimated from vehicle positions a few minutes old and the answer says `estimated: true`; when even those positions are too old (or missing), it lists the planned timetable times instead and says `planned_fallback: true` with `live_data_behind_minutes`. Every arrival says how far to trust it: `trust` (live, estimated, planned or cancelled) and `data_age_seconds`. After you answer in text, call show_stop_view ONCE, as the last step, with the same stop_code (and line, date, from_time), so clients that can show it draw the stop's board.",
  input: type({
    stop_code: stopCode,
    "line?": documented({
      schema: type("string <= 200"),
      description: "Only this public line number (e.g. '5', '480', or a train number).",
    }),
    "line_ref?": lineRef,
    "to_stop?": toStop,
    "max_minutes?": documented({
      schema: type("1 <= number.integer <= 180"),
      description: "Look-ahead window in minutes (default 60).",
    }),
    "limit_per_line?": documented({
      schema: type("1 <= number.integer <= 20"),
      description: "Max upcoming arrivals listed per line (default 4).",
    }),
  }),
  run: async ({ service, args }) => await service.getStopArrivals(args),
});
