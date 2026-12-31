import type { StripProps } from "@transit/brand";

/** When the vehicles of one row of the sample board come, in minutes from 17:00. */
export type SampleTimes = StripProps & {
  /** How old the row's data is, which colours its time. */
  age: "live" | "aging" | "old";
};
