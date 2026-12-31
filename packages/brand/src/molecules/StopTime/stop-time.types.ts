import type { Age } from "../../tokens/mode.types.ts";

export type StopTimeProps = {
  /** When it is there: the expected time, or the planned one when nothing newer is known. */
  clock?: string;
  /** The planned time, only when it has moved: it is crossed out. */
  planned?: string;
  /** How old the data is. Leave it out for a time from the timetable alone. */
  age?: Age;
  words?: StopTimeWords;
};

/** The words around a time that moved, in the reader's language: they are only read out. */
export type StopTimeWords = {
  scheduledFor: string;
  expectedAt: string;
};
