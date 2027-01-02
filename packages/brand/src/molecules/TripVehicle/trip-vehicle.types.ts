import type { Age, Mode } from "../../tokens/mode.types.ts";

export type TripVehicleProps = {
  /** The kind of transport, which picks its drawing: a bus, a share taxi, or a train for everything on rails. */
  mode?: Mode;
  /** On its own trip: "The bus is here". Leave it out on a map with several. */
  here?: string;
  /** How it runs and how new that is: "2 min late, updated just now". */
  says?: string;
  /** The kind in words, read before the rest where `here` doesn't say it. */
  kind?: string;
  /** How old the data is, which colours the words. */
  age?: Age;
  /** Pressing it opens its trip. */
  opens?: boolean;
  /** What is read after the rest when it opens its trip. */
  words?: { followTrip?: string };
};
