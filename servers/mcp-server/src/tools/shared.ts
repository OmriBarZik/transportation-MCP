import { type } from "arktype";
import { documented } from "./tool.ts";

export const stopCode = documented({
  schema: type(/^\d{1,6}$/),
  description: 'Stop code — the number on the stop sign (e.g. "21472"). Get it from search_stops.',
  expected: "the numeric code on the stop sign, e.g. 21472",
});

export const serviceDate = documented({
  schema: type(/^\d{4}-\d{2}-\d{2}$/),
  description:
    "Service date YYYY-MM-DD (Israel time). Defaults to today. The MOT feed covers roughly the next 2 months.",
  expected: "a date in YYYY-MM-DD format",
});

export const lineRef = documented({
  schema: type(/^\d{1,12}(,\d{1,12}){0,49}$/),
  description:
    "line_ref (GTFS route_id / SIRI LineRef) from search_lines, get_stop_lines or get_stop_arrivals.",
  expected: "a numeric line_ref, e.g. 10933",
});

/** One line_ref, for a tool that answers about a single line. */
export const singleLineRef = documented({
  schema: type(/^\d{1,12}$/),
  description:
    "line_ref (GTFS route_id / SIRI LineRef) from search_lines, get_stop_lines, get_stop_arrivals or get_stop_schedule.",
  expected: "one numeric line_ref, e.g. 10933",
});

/** The stop a rider wants to reach from the one asked about: narrows that stop's list, plans no route. */
export const toStop = documented({
  schema: type(/^\d{1,6}$/),
  description:
    "Only trips that continue from stop_code to this stop (its stop code, from search_stops), with the planned arrival there (arrives_at_to_stop, ride_minutes). Answers 'does this go to X, and when do I get there' in one call. It only narrows this stop's list: no transfers, no route planning.",
  expected: "the numeric code of the stop to reach, e.g. 28627",
});

/** A wall-clock time HH:MM (Israel time). */
export function clockTime(description: string): typeof stopCode {
  return documented({
    schema: type(/^\d{1,2}:\d{2}$/),
    description,
    expected: "a time in HH:MM format",
  });
}

/** The language a view is drawn in: the user's, which the app's own setting may not match. */
export const viewLanguage = documented({
  schema: type("'he' | 'en'"),
  description:
    'Language of the view: "he" (Hebrew, right to left) when the user writes in Hebrew, "en" otherwise. Without it, the view follows the app\'s language setting.',
  expected: '"he" or "en"',
});
