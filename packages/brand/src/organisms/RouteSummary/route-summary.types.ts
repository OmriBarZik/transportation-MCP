import type {
  RouteTimesProps,
  RouteTimesWords,
} from "../../molecules/RouteTimes/route-times.types.ts";

export type RouteSummaryProps = {
  /** Where from: "Leave German Colony, Haifa". */
  from?: string;
  /** When it leaves and gets there. */
  times?: Omit<RouteTimesProps, "words">;
  /** How long, how many changes and how much walking. */
  facts?: string;
  /** What may go wrong, in a few words: the part where it happens says the rest. */
  warning?: string;
  /** What the minutes count: "Leave in", or "There in" once on the way. With no minutes it says it all: "Leave now". */
  lead?: string;
  /** How long until then, for the coming hour. */
  minutes?: number;
  words?: RouteSummaryWords;
};

/** The words around the numbers, in the reader's language. */
export type RouteSummaryWords = RouteTimesWords & {
  /** The unit of the minutes: "min". */
  inMinutes: string;
};
