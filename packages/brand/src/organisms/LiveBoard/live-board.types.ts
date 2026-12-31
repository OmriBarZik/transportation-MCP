import type { ScaleProps } from "../../atoms/Scale/scale.types.ts";
import type { LiveRowProps, LiveRowWords } from "../LiveRow/live-row.types.ts";

export type LiveBoardProps = {
  /** The stop, or what the board is about. */
  name?: string;
  /** A few words beside the name, such as how far around the stop it looks. */
  area?: string;
  /** The words at the two ends of the hour. Without them the board has no hour across the top. */
  scale?: ScaleProps;
  /** A row for each line, the next to come first. */
  rows?: readonly LiveRowProps[];
  /** The words of every row. */
  words?: LiveRowWords;
  /** A few words under the board, about all of it. */
  note?: string;
};
