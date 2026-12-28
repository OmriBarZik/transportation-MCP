import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";
import { clockTime, singleLineRef, stopCode } from "./shared.ts";

/** Which run: also the input of the trip page's own refresh. */
export const tripInput = type({
  line_ref: singleLineRef,
  "stop_code?": documented({
    schema: stopCode,
    description:
      "The stop that `time` is about (its stop code). Default: the line's first stop. The answer always has the whole run.",
  }),
  "time?": clockTime(
    "Planned time HH:MM (Israel time) at stop_code, or at the first stop. The nearest run within 30 minutes is taken.",
  ),
  "date?": documented({
    schema: type(/^\d{4}-\d{2}-\d{2}$/),
    description:
      "The calendar date of `time`, YYYY-MM-DD (Israel time; after midnight it is the new day). Default: the day that puts `time` nearest to now.",
    expected: "a date in YYYY-MM-DD format",
  }),
});

/** `get_trip`: one run of a line, with every stop and its live delay. */
export const getTrip = defineTool({
  name: "get_trip",
  title: "Follow one trip",
  description:
    "One run of a line, from its first stop to its last: where the vehicle is now, how late it is, and when it reaches each stop. Answers 'where is the 07:42 train', 'when does this bus get to Haifa', 'how late is it'. Name the run by line_ref and its planned time at a stop (time + stop_code, as get_stop_arrivals and get_stop_schedule list them), or time alone for its departure from the first stop. Without time: the run under way now, or the next one. Each stop has `planned`, and `expected` when a recent vehicle position gives one; `passed` marks stops behind it. `trust` is estimated or planned; `last_seen` says where the vehicle was and how old that is. It follows one vehicle: no transfers, no route planning.",
  input: tripInput,
  run: async ({ service, args }) => await service.getTrip(args),
});
