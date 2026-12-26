import type { StopVisit } from "./sources/realtime.types.ts";

/**
 * How far one arrival can be trusted: `live` (a fresh prediction from the
 * vehicle), `estimated` (from a position minutes old), `planned` (the trip is
 * listed but no vehicle has reported) or `cancelled`.
 */
export type ArrivalTrust = "live" | "estimated" | "planned" | "cancelled";

export type ArrivalTrustProps = {
  visit: StopVisit;
  /** The whole answer is an estimate (Stride positions, not live predictions). */
  estimated: boolean;
};

export type DataAgeProps = {
  visit: StopVisit;
  /** When the source answered: the age of a visit that has no time of its own. */
  responseTime: Date;
  now: Date;
};
