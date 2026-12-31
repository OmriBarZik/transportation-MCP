import type { Mode } from "../../tokens/mode.types.ts";

/** What a strip shows of the next hour, in minutes from now (0 to 60). */
export type StripProps = {
  /** Printed marks: the timetable. */
  planned: readonly number[];
  /** Holes: vehicles on their way. */
  live: readonly number[];
};

/** One mark on a strip. */
export type StripMark = { kind: "quarter" | "printed" | "hole"; minute: number };

/** The strip as a component: what it shows, and its colour. */
export type StripAtomProps = Partial<StripProps> & {
  /** The kind of transport, which is the colour. Leave it out when something around the strip sets it. */
  mode?: Mode;
};
