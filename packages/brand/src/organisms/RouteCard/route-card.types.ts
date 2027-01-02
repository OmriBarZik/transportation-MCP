import type { RouteTicketProps } from "../../molecules/RouteTicket/route-ticket.types.ts";
import type {
  RouteTimesProps,
  RouteTimesWords,
} from "../../molecules/RouteTimes/route-times.types.ts";

export type RouteCardProps = {
  /** Over the way that someone chose, who did: "The assistant's pick". It gives the card a black edge. */
  pick?: string;
  /** When it leaves and gets there. */
  times?: Omit<RouteTimesProps, "words">;
  /** How long all of it is: "47 min". */
  total?: string;
  /** Its rides and its walks. */
  parts?: RouteTicketProps["parts"];
  /** How many changes, and how much walking. */
  facts?: string;
  /** The one thing it has over every other way: "Arrives first". */
  merit?: string;
  /** What may go wrong: a change with no time to spare, or one that is missed. */
  warning?: string;
  /** Why it is the pick, in the words of whoever picked it. */
  reason?: string;
  /** A departure that doesn't run: "The 10:13 departure is cancelled". */
  cancelled?: string;
  /** When it leaves after that: "Then: 10:43, 11:13". */
  later?: string;
  words?: RouteTimesWords;
};
