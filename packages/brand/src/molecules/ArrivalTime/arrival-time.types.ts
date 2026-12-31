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
  /** Minutes until it comes. A word in their place, such as "Now" or a time from the timetable, has no unit after it. */
  minutes?: number | string;
  /** The time on the clock it comes at. */
  clock?: string;
  /** The planned time, only when it has moved: it is crossed out. */
  planned?: string;
  /** Instead of a time: the planned times at which nothing came, crossed out. The slot says so in words. */
  missed?: readonly string[];
  /** Small words under it, each on a line of its own: "Platform 3", or "Cancelled". */
  states?: readonly string[];
  /** What the colour says, in words: "A few minutes old". Only read out, so say it nowhere else. */
  sure?: string;
  /** How old the data is. Leave it out for a time from the timetable alone. */
  age?: Age;
  words?: ArrivalTimeWords;
};
