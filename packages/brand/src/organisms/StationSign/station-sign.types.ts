import type { Age, Mode } from "../../tokens/mode.types.ts";

export type StationSignProps = {
  /** The stop's name. */
  name?: string;
  /** Small words under it: whether the times are live, and how often they change. */
  lead?: string;
  /** The time now. */
  clock?: string;
  /** What leaves next, the soonest first: only as many as fit, because nobody scrolls a sign. */
  rows?: readonly SignRow[];
  words?: StationSignWords;
};

/** One vehicle on the sign. */
export type SignRow = {
  number?: string | number;
  mode?: Mode;
  /** Where it goes, without its city. */
  to?: string;
  /** Minutes until it comes. A word or a time in their place, such as "Now" or "17:40", has no unit after it. */
  when?: number | string;
  /** Small words under that, for a time from the timetable alone. */
  by?: string;
  /** How old the data is. */
  age?: Age;
  /** Pressing the row opens its trip. */
  opens?: boolean;
};

/** The words of the sign, in the reader's language. */
export type StationSignWords = {
  line: string;
  inMinutes: string;
  /** The name of the button that leaves the full screen. */
  leaveFull: string;
};
