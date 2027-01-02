import type { Age } from "../../tokens/mode.types.ts";

export type RouteTimesProps = {
  /** When the rider sets out, with the walk to the first stop. */
  leaves?: string;
  /** When the rider is there, after the last walk. */
  arrives?: string;
  /** How old the data of the first ride is. Leave it out for the timetable alone. */
  leavesAge?: Age;
  /** The same for the last ride. */
  arrivesAge?: Age;
  /** Over the times, when it is not today: "Tomorrow". */
  day?: string;
  /** The first ride is cancelled, so the times are crossed out. */
  cancelled?: boolean;
  words?: RouteTimesWords;
};

/** The words around the times, in the reader's language: they are only read out. */
export type RouteTimesWords = { leaveAt: string; arriveAt: string; cancelled: string };
