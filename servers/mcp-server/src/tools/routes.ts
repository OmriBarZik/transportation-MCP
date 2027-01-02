import { type } from "arktype";
import { documented } from "./tool.ts";
import { clockTime, lineRef, serviceDate, stopCode } from "./shared.ts";

/** A walk between two rides, or at either end. */
const walkLeg = type({
  walk_minutes: documented({
    schema: type("1 <= number.integer <= 120"),
    description:
      "A walk, in minutes: to the first stop, between two stops, or from the last one. Your own estimate. Leave it out when the change is at the same stop.",
  }),
});

/** A ride between two stops, on the lines that may be taken. */
const rideLeg = type({
  from_stop: documented({
    schema: stopCode,
    description: "Stop code where the rider gets on, on the right side of the street.",
  }),
  to_stop: documented({
    schema: stopCode,
    description: "Stop code where the rider gets off, later on the same line.",
  }),
  "line?": documented({
    schema: type("string <= 200"),
    description:
      "Only this public line number. Don't give a train number here: it is one run a day, so use mode rail.",
  }),
  "line_ref?": lineRef,
  "mode?": documented({
    schema: type("'bus' | 'rail' | 'light_rail' | 'share_taxi'"),
    description:
      "Any line of this kind that goes there, such as rail for the next train. Without line, line_ref or mode, any line that goes there counts.",
  }),
});

/** The ways to follow and when, shared by get_route_times and show_routes. */
export const routesInput = type({
  ways: documented({
    schema: type({
      legs: documented({
        schema: walkLeg.or(rideLeg).array().atLeastLength(1).atMostLength(13),
        description: "The parts of this way, in order: walks and rides.",
      }),
    })
      .array()
      .atLeastLength(1)
      .atMostLength(6),
    description:
      "The ways to get there that you planned, 1 to 6. One is fine: then it is that trip, part by part.",
  }),
  "depart_after?": clockTime(
    "The earliest the rider can set out, HH:MM Israel time. Default: now. Without date, the next such time.",
  ),
  "date?": serviceDate,
  "departures?": documented({
    schema: type("1 <= number.integer <= 4"),
    description: "How many departures of each way (default 3).",
  }),
});
