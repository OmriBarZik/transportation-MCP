import type { StripProps } from "../../atoms/Strip/strip.types.ts";
import type {
  ArrivalTimeProps,
  ArrivalTimeWords,
} from "../../molecules/ArrivalTime/arrival-time.types.ts";
import type { DestinationNote } from "../../molecules/Destination/destination.types.ts";
import type { Mode } from "../../tokens/mode.types.ts";

/** The words of a row, in the reader's language. */
export type LiveTableRowWords = ArrivalTimeWords & {
  /** The word "line", read before the number. */
  line: string;
  /** Before the times after this one: "Then". */
  after: string;
  /** Read after a time that was cancelled. */
  cancelled: string;
  /** Read after the name when the row opens its trip. */
  followTrip: string;
};

/** An arrival after the next one. */
export type LaterArrival = { clock: string; cancelled?: boolean };

export type LiveTableRowProps = {
  /** The line's number. */
  number?: string | number;
  /** The kind of transport, which is the colour of the ticket and the strip. */
  mode?: Mode;
  /** Where it goes. */
  to?: string;
  /** Small words under that: who runs it. */
  notes?: readonly DestinationNote[];
  /** When the next one comes. A cancelled one has its time as `minutes`, no `clock`, and says so in `states`. */
  time?: Pick<ArrivalTimeProps, "minutes" | "clock" | "planned" | "states" | "sure" | "age">;
  /** The arrivals after this one, under its notes. */
  after?: readonly LaterArrival[];
  /** Its next hour: the timetable, and the vehicles on their way. */
  strip?: StripProps;
  /** Pressing the row opens its trip, so it ends in an arrow and its name is a button. */
  opens?: boolean;
  words?: LiveTableRowWords;
};
