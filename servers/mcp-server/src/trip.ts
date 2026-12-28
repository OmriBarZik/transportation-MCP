import { MAX_POSITION_AGE_MS } from "./sources/stride-positions.ts";
import { addDays } from "./sources/gtfs-timetable.ts";
import { israelDate, israelLocalToUtc, parseTimestamp } from "./util/time.ts";
import { placeVehicle } from "./vehicle-place.ts";
import type { StopCall } from "./sources/gtfs-timetable.types.ts";
import type { StrideVehicleLocation } from "./sources/stride.types.ts";
import type {
  ClosestToNowProps,
  FollowRunProps,
  LastSeen,
  LastSeenProps,
  PickAroundNowProps,
  PickByTimeProps,
  RunProgress,
  StartOfProps,
  VehicleOfRunProps,
} from "./trip.types.ts";

const MINUTE_MS = 60_000;
/** Farthest a run can be from the time asked for: a rider's "the 07:42" may be a live ETA, or from memory. */
const TIME_TOLERANCE_MS = 30 * MINUTE_MS;
/** A run can still be under way this long after its planned end. */
const LATE_END_MS = 30 * MINUTE_MS;
/** A run that left the stop this long ago is still "the next one": it may be a little late. */
const JUST_LEFT_MS = 2 * MINUTE_MS;
/** Farthest a vehicle's reported start can be from the planned start of its run. */
const START_TOLERANCE_MS = 20 * MINUTE_MS;
/** An expected time this far in the past means the stop was passed since the last report. */
const PASSED_GRACE_MS = MINUTE_MS;

/** The instant of "HH:MM" on the day that puts it nearest to now: 23:50 asked just after midnight was yesterday. */
export function closestToNow({ time, now }: ClosestToNowProps): Date {
  const today = israelDate(now);
  const [nearest] = [0, -1, 1]
    .map((days) => israelLocalToUtc({ date: addDays({ date: today, days }), time }))
    .toSorted(
      (first, second) =>
        Math.abs(first.getTime() - now.getTime()) - Math.abs(second.getTime() - now.getTime()),
    );
  return nearest;
}

/** The call nearest to a time, at most half an hour from it. */
export function pickByTime({ calls, wanted }: PickByTimeProps): StopCall | undefined {
  const distance = (call: StopCall): number => Math.abs(call.time.getTime() - wanted.getTime());
  const [nearest] = calls.toSorted((first, second) => distance(first) - distance(second));
  return nearest && distance(nearest) <= TIME_TOLERANCE_MS ? nearest : undefined;
}

/**
 * The run a rider means without naming a time: the newest one under way, else
 * the next to come, else the last one gone. `calls` are in time order.
 */
export function pickAroundNow({ calls, now, rideMs }: PickAroundNowProps): StopCall | undefined {
  const at = now.getTime();
  const underWay = rideMs > 0 ? rideMs + LATE_END_MS : JUST_LEFT_MS;
  const running = calls.filter(
    ({ time }) => time.getTime() <= at && time.getTime() + underWay >= at,
  );
  return running.at(-1) ?? calls.find(({ time }) => time.getTime() > at) ?? calls.at(-1);
}

/** The planned start a vehicle's reported one means: the line's nearest, at most 20 minutes off. */
export function startOf({ position, starts }: StartOfProps): Date | undefined {
  const reported = parseTimestamp(position.siri_ride__scheduled_start_time);
  if (!reported) {
    return undefined;
  }
  const distance = (start: Date): number => Math.abs(start.getTime() - reported.getTime());
  const [nearest] = starts.toSorted((first, second) => distance(first) - distance(second));
  return nearest && distance(nearest) <= START_TOLERANCE_MS ? nearest : undefined;
}

/** The newest position of the vehicle on this run: the one whose reported start is this run's, not another's. */
export function vehicleOfRun({
  positions,
  start,
  starts,
  now,
}: VehicleOfRunProps): StrideVehicleLocation | undefined {
  const onRun = positions.filter((position) => {
    const recorded = parseTimestamp(position.recorded_at_time);
    // Some vehicles report a clock hours off; a position "from the future" says nothing.
    return (
      recorded !== undefined &&
      recorded.getTime() <= now.getTime() + MINUTE_MS &&
      startOf({ position, starts })?.getTime() === start.getTime()
    );
  });
  return onRun
    .toSorted((first, second) => first.recorded_at_time.localeCompare(second.recorded_at_time))
    .at(-1);
}

/** Where the vehicle was on the run when it last reported, and how late; undefined when it can't be placed. */
export function lastSeen({ calls, stops, vehicle }: LastSeenProps): LastSeen | undefined {
  const recordedAt = parseTimestamp(vehicle?.recorded_at_time);
  if (!vehicle || !recordedAt || !calls.length) {
    return undefined;
  }
  const start = calls[0].time;
  const place = placeVehicle({
    points: stops.map((stop, index) => {
      const seconds = (calls[index].time.getTime() - start.getTime()) / 1000;
      return stop && { lat: stop.lat, lon: stop.lon, seconds };
    }),
    position: { lat: vehicle.lat, lon: vehicle.lon },
    elapsedSeconds: (recordedAt.getTime() - start.getTime()) / 1000,
  });
  if (!place) {
    return undefined;
  }
  // Not past its first leg before its start time: it leaves on time.
  if (place.index === 0 && recordedAt < start) {
    return { recordedAt, index: 0, atStop: true, delayMs: 0 };
  }
  const plannedHere = start.getTime() + place.seconds * 1000;
  return {
    recordedAt,
    index: place.index,
    atStop: place.atStop,
    delayMs: recordedAt.getTime() - plannedHere,
  };
}

/**
 * A run as it stands now. With a position recent enough (the same ten minutes
 * as arrivals), the vehicle's delay there carries on to the stops ahead;
 * without one, the stops go by the timetable, and an older position only says
 * where the vehicle was and which stops it must have passed.
 */
export function followRun(run: FollowRunProps): RunProgress {
  const { calls, now } = run;
  const seen = lastSeen(run);
  const recent =
    seen && now.getTime() - seen.recordedAt.getTime() <= MAX_POSITION_AGE_MS ? seen : undefined;
  const stops = calls.map((call, index) => {
    const left = seen && (index < seen.index || (index === seen.index && !seen.atStop));
    // An older delay is still the best guess of what is behind the vehicle, but gives no expected times.
    const due = call.time.getTime() + (seen?.delayMs ?? 0);
    const passed = left === true || due < now.getTime() - PASSED_GRACE_MS;
    return {
      passed,
      expected: recent && !passed ? new Date(Math.max(due, now.getTime())) : undefined,
    };
  });
  const state = stops.every((stop) => stop.passed)
    ? "finished"
    : stops[0].passed
      ? "running"
      : "not_started";
  return { state, estimated: recent !== undefined, lastSeen: seen, stops };
}
