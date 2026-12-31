import type { DestinationNote } from "../../molecules/Destination/destination.types.ts";
import type { Mode } from "../../tokens/mode.types.ts";

export type PlannedRowProps = {
  /** The line's number. */
  number?: string | number;
  /** The kind of transport, which is the colour of the ticket. */
  mode?: Mode;
  /** Where it goes. */
  to?: string;
  /** Small words under that: who runs it, and whether it only drops off. */
  notes?: readonly DestinationNote[];
  /** When it leaves, by the timetable. */
  time?: string;
  /** Small words under the time: the platform, or that it is of the next day. */
  states?: readonly string[];
  /** Pressing the row opens its trip, so it ends in an arrow and its name is a button. */
  opens?: boolean;
  words?: PlannedRowWords;
};

/** The words of a row, in the reader's language. */
export type PlannedRowWords = {
  /** The word "line", read before the number. */
  line: string;
  /** Read after the name when the row opens its trip. */
  followTrip?: string;
};
