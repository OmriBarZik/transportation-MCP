import type {
  ArrivalTimeProps,
  ArrivalTimeWords,
} from "../../molecules/ArrivalTime/arrival-time.types.ts";
import type { DestinationNote } from "../../molecules/Destination/destination.types.ts";
import type { Mode } from "../../tokens/mode.types.ts";

/** The words of a row, in the reader's language. */
export type BoardRowWords = ArrivalTimeWords & {
  /** The word "line", read before the number. */
  line: string;
  /** Read after the name when the row opens its trip. */
  followTrip: string;
};

export type BoardRowProps = {
  /** The line's number. */
  number?: string | number;
  /** The kind of transport: the colour of the ticket, and the vehicle drawn on it. */
  mode?: Mode;
  /** Where it goes: the place, without its city. */
  to?: string;
  /** Small words under that: the city, when the place doesn't say it. */
  notes?: readonly DestinationNote[];
  /** When it comes, in minutes, or its time in the timetable as `minutes`. */
  time?: Pick<ArrivalTimeProps, "minutes" | "clock" | "planned" | "states" | "sure" | "age">;
  /** It won't come: its time is crossed out, and `states` says so. */
  cancelled?: boolean;
  /** Pressing the row opens its trip, so its name is a button. */
  opens?: boolean;
  words?: BoardRowWords;
};
