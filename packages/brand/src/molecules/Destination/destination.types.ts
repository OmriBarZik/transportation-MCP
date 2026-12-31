import type { Age } from "../../tokens/mode.types.ts";

export type DestinationProps = {
  /** The element: `p` on its own or in a list, `td` in a table. */
  as?: "p" | "td";
  /** Where the line goes. Written in the direction of its own language. */
  to?: string;
  /** Small words under it: the operator, or how old the data is. */
  notes?: readonly DestinationNote[];
};

/** Words under a destination. `age` colours them like the time they are about. */
export type DestinationNote = { text: string; age?: Age };
