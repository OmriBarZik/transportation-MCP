import type { StopTimeProps, StopTimeWords } from "../../molecules/StopTime/stop-time.types.ts";

export type TripStopProps = {
  /** The stop's name. */
  name?: string;
  /** Small words over it, for the stops that matter: "Your stop", or "Last stop". */
  about?: string;
  /** Small words under it: the platform, or that nobody boards there. */
  notes?: string;
  /** When the vehicle is there. */
  time?: Pick<StopTimeProps, "clock" | "planned" | "age">;
  /** In place of a time, in quiet words: when it was there, or how far along the line it is. */
  was?: string;
  /** The vehicle was here, so there is a hole in place of a printed mark. */
  punched?: boolean;
  /** Which stop it is: already passed, the rider's own, the first or the last of a line, or picked on the map. */
  look?: "gone" | "yours" | "end" | "picked";
  /** Pressing the name opens the stop's board. */
  opens?: boolean;
  words?: StopTimeWords;
};
