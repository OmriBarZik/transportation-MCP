import { isCancelled } from "./live-delay.ts";
import type { ArrivalTrust, ArrivalTrustProps, DataAgeProps } from "./trust.types.ts";

/** What every arrival's `trust` value means, for the tools' notes. */
export const TRUST_NOTE =
  "Each arrival has trust: live (a fresh prediction from the vehicle), estimated (from a position a few minutes old), planned (listed, but no vehicle has reported yet, so it is the timetable time) or cancelled; and data_age_seconds: how old the data behind it is. Say so when an answer rests on estimated or planned arrivals, or on data older than about 4 minutes.";

/**
 * How far an arrival can be trusted. A run with no vehicle and no report is
 * only its timetable slot, whatever the source.
 */
export function arrivalTrust({ visit, estimated }: ArrivalTrustProps): ArrivalTrust {
  if (isCancelled(visit.status)) {
    return "cancelled";
  }
  if (!visit.vehicleRef && !visit.recordedAt && !visit.vehicleLocation) {
    return "planned";
  }
  return estimated ? "estimated" : "live";
}

/**
 * Seconds since the data behind an arrival was recorded: the vehicle's own
 * report when it has one, else the source's answer. Never negative (a clock a
 * little ahead counts as fresh).
 */
export function dataAgeSeconds({ visit, responseTime, now }: DataAgeProps): number {
  const seen = visit.recordedAt ?? responseTime;
  return Math.max(0, Math.round((now.getTime() - seen.getTime()) / 1000));
}
