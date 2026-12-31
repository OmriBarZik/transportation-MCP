import type { StopTimeProps, StopTimeWords } from "../../molecules/StopTime/stop-time.types.ts";

export type YourStopProps = {
  /** The stop's name. */
  name?: string;
  /** Minutes until the vehicle is there, or a word such as "Now". Leave it out for a trip that isn't soon. */
  minutes?: number | string;
  /** When it is there. */
  time?: Pick<StopTimeProps, "clock" | "planned" | "age">;
  /** In place of a time, once it was there: "Passed here at 17:04". */
  passed?: string;
  words?: YourStopWords;
};

/** The words around the stop, in the reader's language. */
export type YourStopWords = StopTimeWords & {
  /** Over the stop's name: "Your stop". */
  yourStop: string;
  /** The unit of the minutes: "min". */
  inMinutes: string;
};
