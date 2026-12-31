import type { ScaleProps } from "../../atoms/Scale/scale.types.ts";

export type BoardTableProps = {
  /** What the table is, only read out: "Live arrivals". */
  caption?: string;
  /** The word over each of the three columns: the line, where it goes, and when. */
  headers?: readonly [string, string, string];
  /** An hour across the top, with no words in it yet: a script says them. */
  hour?: boolean;
  /** The words at the two ends of the hour. */
  scale?: ScaleProps;
};
