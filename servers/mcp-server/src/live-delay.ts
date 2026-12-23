import type {
  PlannedWindowOptions,
  MatchPlannedOptions,
  DelayMinutesOptions,
} from "./live-delay.types.ts";

/** How far before its live ETA a train's planned call can be: a train running this late is still matched. */
const PLANNED_LOOKBACK_MS = 4 * 3_600_000;
/** How far after its live ETA a train's planned call can be: trains run early by a few minutes at most. */
const PLANNED_LOOKAHEAD_MS = 15 * 60_000;

/** True when a SIRI ArrivalStatus says the run is cancelled. */
export function isCancelled(status: string | undefined): boolean {
  return status?.toLowerCase() === "cancelled";
}

/** The window of planned calls worth reading to match live ETAs between `earliest` and `latest`. */
export function plannedWindow({ earliest, latest }: PlannedWindowOptions): {
  from: Date;
  to: Date;
} {
  return {
    from: new Date(earliest.getTime() - PLANNED_LOOKBACK_MS),
    to: new Date(latest.getTime() + PLANNED_LOOKAHEAD_MS),
  };
}

/**
 * The planned call a live ETA belongs to: of a train's planned calls at the stop,
 * the one nearest the ETA, at most 4 hours before it or 15 minutes after.
 * Israel Railways runs one trip per route and day, so for trains this is exact;
 * it is not used for buses, whose next trip may be minutes away.
 */
export function matchPlanned({ expected, planned }: MatchPlannedOptions): Date | undefined {
  const { from, to } = plannedWindow({ earliest: expected, latest: expected });
  let best: Date | undefined;
  for (const time of planned) {
    if (time < from || time > to) {
      continue;
    }
    const distance = Math.abs(time.getTime() - expected.getTime());
    if (!best || distance < Math.abs(best.getTime() - expected.getTime())) {
      best = time;
    }
  }
  return best;
}

/** Whole minutes from the planned time to the live ETA; negative when early. */
export function delayMinutes({ expected, planned }: DelayMinutesOptions): number {
  return Math.round((expected.getTime() - planned.getTime()) / 60_000);
}
