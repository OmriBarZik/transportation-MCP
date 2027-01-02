import type { Age } from "../../tokens/mode.types.ts";

export type StatusNoteProps = {
  /** The first words, in bold: "Live", or "Timetable". */
  lead?: string;
  /** How old the data is, which colours the first words. Leave it out for the timetable. */
  age?: Age;
  /** The rest: "Updated at 09:11, updates every 30 seconds." A full stop goes between by itself. */
  text?: string;
  /** What a button beside it does, such as "Try now". */
  action?: string;
  /** With no frame: one quiet line, where the rows matter more. */
  plain?: boolean;
};
