import type { Age } from "../../tokens/mode.types.ts";

export type PickedCardProps = {
  /** The stop, or where the vehicle is. */
  name?: string;
  /** Small words under it: how the vehicle runs, or how far the stop is along the line. */
  says?: string;
  /** How old the data is, for a vehicle: it colours the small words. */
  age?: Age;
  /** What the button does, such as "Open the trip". */
  action?: string;
};
