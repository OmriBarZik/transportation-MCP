import type { Mode } from "../../tokens/mode.types.ts";

export type RouteTicketProps = {
  /** The rides and the walks, in their order. */
  parts?: readonly (TicketRide | TicketWalk)[];
};

/** One ride: a piece of the ticket. */
export type TicketRide = {
  /** The kind of transport, which is its colour and its drawing. */
  mode?: Mode;
  /** The kind in words, for whoever can't see it: "Bus". */
  kind?: string;
  /** The line's number. Leave it out for a train, whose number means nothing to a rider. */
  number?: string | number;
  /** How long the ride is, which is how wide its piece is. */
  minutes?: number;
  /** The run is cancelled: its piece is striped, and its number crossed out. */
  cancelled?: boolean;
};

/** A walk between two rides, or at either end. */
export type TicketWalk = {
  /** Its minutes. */
  walk: number | undefined;
  /** The same in words, for a screen reader: "9 min walk". */
  says?: string;
};
