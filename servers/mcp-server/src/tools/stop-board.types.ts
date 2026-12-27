import type { TransitService } from "../service.ts";
import type { JsonObject } from "../service.types.ts";

/** What a stop's board is drawn from: the stop, live or planned, and the filters. */
export type StopBoardArgs = {
  stop_code: string;
  planned?: boolean;
  line?: string;
  line_ref?: string;
  to_stop?: string;
  date?: string;
  from_time?: string;
  trips?: number;
  language?: "he" | "en";
};

/** The service calls a board needs (a fake in tests). */
export type BoardService = Pick<TransitService, "getStopSchedule" | "getStopArrivals">;

export type StopBoardProps = { service: BoardService; args: StopBoardArgs };

/** A board's filters and its service, to look up planned departures with. */
export type PlannedLookupProps = { service: BoardService; args: StopBoardArgs };

/** The first planned departure at or after an instant, within a day. */
export type NextDepartureProps = PlannedLookupProps & { after: Date };

/** The planned departures after a live board's arrivals, up to `trips` rows in all. */
export type UpcomingProps = PlannedLookupProps & { live: JsonObject; trips: number; now: Date };

/** A planned departure's Israel date and "HH:MM", with the day it falls on. */
export type DepartureAtProps = { departure: JsonObject; date: string };
