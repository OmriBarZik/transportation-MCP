import type { StripProps } from "../../atoms/Strip/strip.types.ts";
import type {
  ArrivalTimeProps,
  ArrivalTimeWords,
} from "../../molecules/ArrivalTime/arrival-time.types.ts";
import type { DestinationNote } from "../../molecules/Destination/destination.types.ts";
import type { Mode } from "../../tokens/mode.types.ts";

/** The words of a row, in the reader's language. */
export type LiveRowWords = ArrivalTimeWords & {
  /** The word "line", read before the number. */
  line: string;
};

export type LiveRowProps = {
  /** The element: `li` in a board of several lines, `div` for the only one. */
  as?: "li" | "div";
  /** The line's number. */
  number?: string | number;
  /** The kind of transport, which is the colour of the ticket and the strip. */
  mode?: Mode;
  /** Where it goes. */
  to?: string;
  /** Small words under that: who runs it, and how old the data is when it isn't new. */
  notes?: readonly DestinationNote[];
  /** When the next one comes. */
  time?: Pick<ArrivalTimeProps, "minutes" | "clock" | "planned" | "missed" | "age">;
  /** A last word under the time: "live", or that it never came. */
  last?: string;
  /** Its next hour: the timetable, and the vehicles on their way. */
  strip?: StripProps;
  words?: LiveRowWords;
};
