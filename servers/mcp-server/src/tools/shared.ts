import { type } from "arktype";
import { documented } from "./tool.ts";

export const stopCode = documented(
  type(/^\d{1,6}$/),
  'Stop code — the number on the stop sign (e.g. "21472"). Get it from search_stops.',
  "the numeric code on the stop sign, e.g. 21472",
);

export const serviceDate = documented(
  type(/^\d{4}-\d{2}-\d{2}$/),
  "Service date YYYY-MM-DD (Israel time). Defaults to today. The MOT feed covers roughly the next 2 months.",
  "a date in YYYY-MM-DD format",
);

export const lineRef = documented(
  type(/^\d{1,12}(,\d{1,12}){0,49}$/),
  "line_ref (GTFS route_id / SIRI LineRef) from search_lines, get_stop_lines or get_stop_arrivals.",
  "a numeric line_ref, e.g. 10933",
);

/** A wall-clock time HH:MM (Israel time). */
export function clockTime(description: string): typeof stopCode {
  return documented(type(/^\d{1,2}:\d{2}$/), description, "a time in HH:MM format");
}
