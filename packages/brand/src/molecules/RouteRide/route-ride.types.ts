import type { Age, Mode } from "../../tokens/mode.types.ts";

export type RouteRideProps = {
  /** The kind of transport, which is the colour of its strip and picks its drawing. */
  mode?: Mode;
  /** The line, and where it goes: "Line 271 to Nahariya". */
  line?: string;
  /** How far it is: "9 stops, 31 min". */
  about?: string;
  /** How it runs and how new that is, or that the time is the timetable's. */
  runs?: string;
  /** How old the data is, which colours those words. */
  age?: Age;
  /** Pressing it opens its trip. */
  opens?: boolean;
  /** What is read after the rest when it opens its trip. */
  words?: { followTrip?: string };
};
