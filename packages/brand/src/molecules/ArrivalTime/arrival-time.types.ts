import type { Age } from "../../tokens/mode.types.ts";

/** What is said around the numbers, in the reader's language. */
export type ArrivalTimeWords = {
  /** The short unit that is seen: "min". */
  inMinutes: string;
  /** The unit that is read out: "minutes". */
  minutes: string;
  /** Read before the planned time, when it has moved. */
  scheduledFor: string;
  /** Read before the time it is expected at now. */
  expectedAt: string;
};

export type ArrivalTimeProps = {
  /** The element: `p` on its own or in a list, `td` in a table. */
  as?: "p" | "td";
  /** Minutes until it comes. */
  minutes?: number;
  /** The time on the clock it comes at. */
  clock?: string;
  /** The planned time, only when it has moved: it is crossed out. */
  planned?: string;
  /** Instead of a time: the planned times at which nothing came, crossed out. The slot says so in words. */
  missed?: readonly string[];
  /** How old the data is. Leave it out for a time from the timetable alone. */
  age?: Age;
  words?: ArrivalTimeWords;
};
