import type { ArrivalTimeWords } from "@transit/brand/molecules/ArrivalTime/arrival-time.types.ts";

/** The words a story shows, in one language. */
export type Words = {
  now: string;
  hour: string;
  /** What the components say around the data, by their `data-word` names. */
  parts: ArrivalTimeWords & { line: string };
  destination: string;
  longDestination: string;
  operator: string;
  aging: string;
  old: string;
  cancelled: string;
  headline: string;
  start: string;
  showAll: string;
  allLines: string;
  text: string;
};
