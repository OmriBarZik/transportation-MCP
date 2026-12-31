import type { Age } from "../../tokens/mode.types.ts";

export type DestinationProps = {
  /** The element: `p` on its own or in a list, `td` in a table. */
  as?: "p" | "td";
  /** Where the line goes. Written in the direction of its own language. */
  to?: string;
  /** Small words under it: the operator, or how old the data is. */
  notes?: readonly DestinationNote[];
  /** The name is a button that opens the trip, for a keyboard: in a view, where a finger presses the whole row. */
  opens?: boolean;
  /** What is read after the name when it opens the trip. */
  words?: DestinationWords;
};

/** What the button in the name says besides it. */
export type DestinationWords = { followTrip?: string };

/** Words under a destination. `age` colours them like the time they are about. */
export type DestinationNote = { text: string; age?: Age };
