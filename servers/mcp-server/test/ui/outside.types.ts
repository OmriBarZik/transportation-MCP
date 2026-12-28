import type { StrideVehicleLocation } from "../../src/sources/stride.types.ts";
import type { ArrivalProps } from "./world.types.ts";

/** What the outside services answer from, which a test sets up and changes as it goes. */
export type OutsideState = {
  /** The buses curlbus predicts, by stop code. */
  arrivals: Record<string, ArrivalProps[]>;
  /** The buses Stride has seen. */
  buses: StrideVehicleLocation[];
};

export type BreakDownProps = { url: string; status: number };
