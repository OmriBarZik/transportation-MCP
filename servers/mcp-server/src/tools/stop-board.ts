import { type } from "arktype";
import { documented } from "./tool.ts";
import { clockTime, lineRef, serviceDate, stopCode, toStop, viewLanguage } from "./shared.ts";
import { addDays } from "../sources/gtfs-timetable.ts";
import { israelDate, israelLocalToUtc, toIsraelHHMM, toIsraelIso } from "../util/time.ts";
import type { JsonObject } from "../service.types.ts";
import type {
  DepartureAtProps,
  NextDepartureProps,
  StopBoardProps,
  UpcomingProps,
} from "./stop-board.types.ts";

/** How far ahead a board looks for "the next trips" or the next departure. */
const LOOKAHEAD_HOURS = 24;

/** The window of a planned board when it is not counted in trips. */
const WINDOW_HOURS = 2;

/** The arguments of a stop's board, shared by show_stop_view and the view's own refresh. */
export const stopBoardInput = type({
  stop_code: stopCode,
  "planned?": documented({
    schema: type("boolean"),
    description: "Show the planned timetable instead of live arrivals. Default false.",
  }),
  "line?": documented({
    schema: type("string <= 200"),
    description: "Only this public line number.",
  }),
  "line_ref?": lineRef,
  "to_stop?": toStop,
  "date?": serviceDate,
  "from_time?": clockTime("Start time HH:MM Israel time, for the planned timetable."),
  "trips?": documented({
    schema: type("1 <= number.integer <= 20"),
    description:
      "Count the board in trips instead of hours: the next N departures, whatever the hour (within a day). Use with line or to_stop.",
  }),
  "language?": viewLanguage,
});

/** A planned departure's calendar date and time: `next_day` moves it to the day after. */
function departureAt({ departure, date }: DepartureAtProps): JsonObject {
  return {
    date: departure.next_day === true ? addDays({ date, days: 1 }) : date,
    time: departure.time,
  };
}

/** The first planned departure at or after `after` (within a day), with its date. */
async function nextDeparture({
  service,
  args,
  after,
}: NextDepartureProps): Promise<JsonObject | undefined> {
  const schedule = await service.getStopSchedule({
    stop_code: args.stop_code,
    line: args.line,
    line_ref: args.line_ref,
    to_stop: args.to_stop,
    date: israelDate(after),
    from_time: toIsraelHHMM(after),
    hours: LOOKAHEAD_HOURS,
    limit: 1,
  });
  const [first] = schedule.departures;
  if (!first) {
    return undefined;
  }
  return {
    ...departureAt({ departure: first, date: String(schedule.date) }),
    line_number: first.line_number,
    mode: first.mode,
    to: first.to,
    to_en: first.to_en,
  };
}

/** The objects in a list from the service's JSON (none when it is not a list). */
function objectsOf(value: unknown): JsonObject[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is JsonObject =>
          typeof item === "object" && item !== null && !Array.isArray(item),
      )
    : [];
}

/** "HH:MM" of every live arrival's planned time, per line, to know which planned trips it covers. */
function plannedTimesOf(live: JsonObject): Set<string> {
  const covered = new Set<string>();
  for (const group of objectsOf(live.lines)) {
    for (const arrival of objectsOf(group.arrivals)) {
      covered.add(`${String(group.line_number)} ${String(arrival.planned ?? arrival.eta)}`);
    }
  }
  return covered;
}

/** How many arrivals a live board lists. */
function arrivalCount(live: JsonObject): number {
  return objectsOf(live.lines).reduce((sum, group) => sum + objectsOf(group.arrivals).length, 0);
}

/** The planned trips after a live board's own arrivals, so the board shows `trips` in all. */
async function upcoming({ service, args, live, trips, now }: UpcomingProps): Promise<JsonObject[]> {
  const room = trips - arrivalCount(live);
  if (room <= 0) {
    return [];
  }
  const schedule = await service.getStopSchedule({
    stop_code: args.stop_code,
    line: args.line,
    line_ref: args.line_ref,
    to_stop: args.to_stop,
    date: israelDate(now),
    from_time: toIsraelHHMM(now),
    hours: LOOKAHEAD_HOURS,
    limit: trips + 10,
  });
  const covered = plannedTimesOf(live);
  const nowMs = now.getTime();
  return schedule.departures
    .filter((departure) => {
      const at = departureAt({ departure, date: String(schedule.date) });
      const leaves = israelLocalToUtc({ date: String(at.date), time: String(at.time) }).getTime();
      return (
        leaves >= nowMs &&
        !covered.has(`${String(departure.line_number)} ${String(departure.time)}`)
      );
    })
    .slice(0, room)
    .map((departure) => ({
      ...departure,
      date: departureAt({ departure, date: String(schedule.date) }).date,
    }));
}

/** The planned board, and the next departure after it when it has none. */
async function plannedBoard({ service, args }: StopBoardProps): Promise<JsonObject> {
  const hours = args.trips ? LOOKAHEAD_HOURS : WINDOW_HOURS;
  const data = await service.getStopSchedule({
    stop_code: args.stop_code,
    line: args.line,
    line_ref: args.line_ref,
    to_stop: args.to_stop,
    date: args.date,
    from_time: args.from_time,
    hours,
    limit: args.trips,
  });
  if (data.departures.length) {
    return args.trips ? { ...data, trips: args.trips } : data;
  }
  const start = israelLocalToUtc({ date: String(data.date), time: String(data.from) });
  const after = new Date(start.getTime() + hours * 3_600_000);
  return {
    ...data,
    trips: args.trips,
    next_departure: (await nextDeparture({ service, args, after })) ?? null,
  };
}

/** The live board; with `trips`, planned trips after its arrivals; when empty, the next planned departure from now. */
async function liveBoard({ service, args }: StopBoardProps): Promise<JsonObject> {
  const data = await service.getStopArrivals({
    stop_code: args.stop_code,
    line: args.line,
    line_ref: args.line_ref,
    to_stop: args.to_stop,
  });
  const now = new Date();
  const later = args.trips
    ? await upcoming({ service, args, live: data, trips: args.trips, now })
    : [];
  const board: JsonObject = args.trips ? { ...data, trips: args.trips, upcoming: later } : data;
  if (arrivalCount(data) || later.length) {
    return board;
  }
  // From now, not from the hour's end: a live board can be empty for want of
  // live data while the timetable still has trips in that hour.
  return {
    ...board,
    next_departure: (await nextDeparture({ service, args, after: now })) ?? null,
  };
}

/**
 * The data of a stop's board: live arrivals by default, the planned timetable
 * when asked or when a date or time is given, with the view's language. Both say
 * what time it is, so a timetable can call its day "today" and offer the hours to come.
 */
export async function stopBoard({ service, args }: StopBoardProps): Promise<JsonObject> {
  const planned = args.planned === true || args.date !== undefined || args.from_time !== undefined;
  const data = planned
    ? { ...(await plannedBoard({ service, args })), now: toIsraelIso(new Date()) }
    : await liveBoard({ service, args });
  return { ...data, view_language: args.language };
}
