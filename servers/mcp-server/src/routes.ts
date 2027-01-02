import { addDays } from "./sources/gtfs-timetable.ts";
import { followRun } from "./trip.ts";
import { dataAgeSeconds } from "./trust.ts";
import { isCancelled } from "./live-delay.ts";
import { israelDate, israelLocalToUtc } from "./util/time.ts";
import type { StopVisit } from "./sources/realtime.types.ts";
import type {
  AheadProps,
  Change,
  ChangeToProps,
  FollowWayProps,
  NextRideProps,
  NextRunsProps,
  OvertakesProps,
  PlannedRidesProps,
  Ride,
  RideNow,
  RideNowProps,
  RidesToWatchProps,
  RouteStartProps,
  TakenRide,
  VisitOfProps,
  WayRun,
  WaysCompared,
} from "./routes.types.ts";

const MINUTE_MS = 60_000;
/** A change with less than this to spare, after the walk, is tight. */
const TIGHT_MINUTES = 2;
/** A vehicle this late can still be on its way to the first stop. */
const LATE_MINUTES = 30;
/** Most departures of a way followed to their end, to find the ones worth showing. */
const MOST_FOLLOWED = 24;
/** A departure the rider took is followed for this long after it gets there. */
const AFTER_ARRIVAL_MINUTES = 5;
/** "08:00" asked at 09:00 is this morning, and asked at 21:00 is tomorrow. */
const JUST_PASSED_MS = 2 * 60 * MINUTE_MS;

/** An instant as whole minutes since 1970: what a clock shows, so sums of shown times add up. */
export function minuteOf(time: Date): number {
  return Math.floor(time.getTime() / MINUTE_MS);
}

/** The instant a minute starts. */
export function dateOf(minute: number): Date {
  return new Date(minute * MINUTE_MS);
}

/** A ride by the timetable alone. */
export function plannedNow(ride: Ride): RideNow {
  return { leaves: ride.leaves, arrives: ride.arrives, trust: "planned" };
}

/**
 * When the rider can set out. A time without a date is the next one: today, or
 * tomorrow once it is hours past. Never before now, except on a day gone by.
 */
export function routeStart({ departAfter, date, now }: RouteStartProps): Date {
  const today = israelDate(now);
  if (date !== undefined && date !== today) {
    return israelLocalToUtc({ date, time: departAfter });
  }
  if (departAfter === undefined) {
    return now;
  }
  const wanted = israelLocalToUtc({ date: today, time: departAfter });
  if (date === undefined && now.getTime() - wanted.getTime() > JUST_PASSED_MS) {
    return israelLocalToUtc({ date: addDays({ date: today, days: 1 }), time: departAfter });
  }
  return wanted > now ? wanted : now;
}

/** The ride to take from a minute on: the one that gets there first, and of two such, the one that leaves first. */
function nextRide({ rides, from, timesOf }: NextRideProps): Ride | undefined {
  let best: Ride | undefined;
  let bestTimes: RideNow | undefined;
  for (const ride of rides) {
    if (bestTimes && ride.leaves > bestTimes.arrives) {
      // In the timetable's order: no later one can get there before it.
      break;
    }
    if (ride.leaves < from - LATE_MINUTES) {
      continue;
    }
    const times = timesOf(ride);
    if (times.trust === "cancelled" || times.leaves < from) {
      continue;
    }
    if (!bestTimes || times.arrives < bestTimes.arrives) {
      best = ride;
      bestTimes = times;
    }
  }
  return best;
}

/** The rides of one departure by the timetable alone; undefined when it has none for one of them. */
function plannedRides({ plan, first }: PlannedRidesProps): Ride[] | undefined {
  const rides = [first];
  for (const stage of plan.stages.slice(1)) {
    const at = rides[rides.length - 1].arrives + stage.walkMinutes;
    // A plan never counts on a change with no time at all.
    const ride = nextRide({ rides: stage.rides, from: at + 1, timesOf: plannedNow });
    if (!ride) {
      return undefined;
    }
    rides.push(ride);
  }
  return rides;
}

/**
 * The next ride of a way, and how the change to it goes. When the ride that the
 * timetable gives leaves too soon, or is cancelled, it is the next one that the
 * rider can take.
 */
function changeTo({ stage, planned, now, timesOf }: ChangeToProps): TakenRide | undefined {
  const { rides, walkMinutes } = stage;
  const ready = now + walkMinutes;
  const ride = nextRide({ rides, from: ready, timesOf });
  if (!ride) {
    return undefined;
  }
  const times = timesOf(ride);
  const spareMinutes = times.leaves - ready;
  const change: Change = {
    status: spareMinutes < TIGHT_MINUTES ? "tight" : "ok",
    walkMinutes,
    spareMinutes,
  };
  const wanted = nextRide({ rides, from: planned + walkMinutes + 1, timesOf: plannedNow });
  if (wanted && wanted !== ride) {
    const wantedNow = timesOf(wanted);
    const isGone = wantedNow.leaves < ready;
    if (wantedNow.trust === "cancelled" || isGone) {
      change.status = wantedNow.trust === "cancelled" ? "cancelled" : "missed";
      change.instead = wanted.leaves;
    }
  }
  return { ride, now: times, change };
}

/** One departure of a way, from its first ride to its end; undefined when a later ride has no run left. */
export function followWay({ plan, first, timesOf }: FollowWayProps): WayRun | undefined {
  const firstNow = timesOf(first);
  const rides: TakenRide[] = [{ ride: first, now: firstNow }];
  for (const stage of plan.stages.slice(1)) {
    const before = rides[rides.length - 1];
    const next = changeTo({
      stage,
      planned: before.ride.arrives,
      now: before.now.arrives,
      timesOf,
    });
    if (!next) {
      return undefined;
    }
    rides.push(next);
  }
  const trouble = rides.find(({ change }) => change && change.status !== "ok")?.change?.status;
  const status = trouble === "cancelled" ? "missed" : (trouble ?? "ok");
  const byTimetable = plannedRides({ plan, first })?.at(-1)?.arrives;
  return {
    status: firstNow.trust === "cancelled" ? "cancelled" : status,
    leaves: firstNow.leaves - plan.stages[0].walkMinutes,
    arrives: rides[rides.length - 1].now.arrives + plan.walkAfter,
    plannedArrives: byTimetable === undefined ? undefined : byTimetable + plan.walkAfter,
    walkMinutes:
      plan.stages.reduce((total, stage) => total + stage.walkMinutes, 0) + plan.walkAfter,
    rides,
  };
}

/** Whether there is no reason to take a departure: another leaves no earlier and gets there no later. */
function overtakes({ run, other }: OvertakesProps): boolean {
  return (
    other.status !== "cancelled" &&
    other.leaves >= run.leaves &&
    other.arrives <= run.arrives &&
    (other.leaves > run.leaves || other.arrives < run.arrives)
  );
}

/** Whether two departures have the same times, so one of them is enough. */
function isSame({ run, other }: OvertakesProps): boolean {
  return (
    other.status !== "cancelled" && other.leaves === run.leaves && other.arrives === run.arrives
  );
}

/**
 * The next departures of a way, without the ones a later one overtakes. A
 * cancelled one between them stays, for the rider to know of, as does one that
 * a missed change made worth nothing, and the one the rider took, until it gets
 * there.
 */
export function nextRuns({ plan, from, count, taken, timesOf }: NextRunsProps): WayRun[] {
  const [{ rides, walkMinutes }] = plan.stages;
  const runs = rides
    .filter((ride) => ride === taken || timesOf(ride).leaves - walkMinutes >= from)
    .slice(0, MOST_FOLLOWED)
    .flatMap((first) => followWay({ plan, first, timesOf }) ?? []);
  const shown: WayRun[] = [];
  let left = count;
  for (const [index, run] of runs.entries()) {
    if (run.rides[0].ride === taken) {
      if (run.arrives + AFTER_ARRIVAL_MINUTES >= from) {
        shown.push(run);
      }
      left -= run.leaves >= from ? 1 : 0;
      continue;
    }
    if (left <= 0) {
      break;
    }
    if (run.status === "cancelled") {
      shown.push(run);
      continue;
    }
    const isBeaten =
      runs.some((other) => overtakes({ run, other })) ||
      runs.slice(0, index).some((other) => isSame({ run, other }));
    if (!isBeaten) {
      shown.push(run);
      left -= 1;
    } else if (run.status === "missed") {
      // Worth taking until its change was missed: a rider who counts on it must hear that.
      shown.push(run);
    }
  }
  return shown.toSorted((first, second) => first.leaves - second.leaves);
}

/**
 * The rides whose vehicles matter for a way's next departures: the ones the
 * timetable gives, and at each change the one after it, in case it is missed.
 */
export function ridesToWatch({ plan, from, count, taken }: RidesToWatchProps): Ride[] {
  const [{ rides, walkMinutes }] = plan.stages;
  const board = from + walkMinutes;
  // A late vehicle that should have left is still to come.
  const late = rides.filter((ride) => ride.leaves < board && ride.leaves >= board - LATE_MINUTES);
  const next = rides.filter((ride) => ride.leaves >= board).slice(0, count + 1);
  const firsts = taken ? [taken, ...late, ...next] : [...late, ...next];
  return firsts.flatMap((first) =>
    (plannedRides({ plan, first }) ?? [first]).flatMap((ride, index) => {
      const after =
        index > 0 &&
        nextRide({ rides: plan.stages[index].rides, from: ride.leaves + 1, timesOf: plannedNow });
      return after ? [ride, after] : [ride];
    }),
  );
}

/** The index of the one way with the least of something; undefined when two share it, or there is one way. */
function ahead({ runs, valueOf }: AheadProps): number | undefined {
  const values = runs.map((run) => (run ? valueOf(run) : Number.POSITIVE_INFINITY));
  const least = Math.min(...values);
  const first = values.indexOf(least);
  return Number.isFinite(least) &&
    values.filter(Number.isFinite).length > 1 &&
    values.lastIndexOf(least) === first
    ? first
    : undefined;
}

/** What each way's next departure has over all the others: only numbers, and never which one is best. */
export function compareWays(ways: WayRun[][]): WaysCompared {
  const runs = ways.map((way) => way.find((run) => run.status !== "cancelled"));
  return {
    arrivesFirst: ahead({ runs, valueOf: (run) => run.arrives }),
    fewestChanges: ahead({ runs, valueOf: (run) => run.rides.length }),
    leastWalking: ahead({ runs, valueOf: (run) => run.walkMinutes }),
  };
}

/** What the operators' feed says of a ride, when it gives its planned time: without one, a bus is anyone's guess. */
export function visitOf({ ride, visits }: VisitOfProps): StopVisit | undefined {
  return visits.find(
    (visit) =>
      visit.lineRef === ride.on.routeId &&
      visit.aimedArrival !== undefined &&
      Math.abs(minuteOf(visit.aimedArrival) - ride.leaves) <= 1,
  );
}

/**
 * A ride as it runs now: by the operators' prediction at its first stop, else
 * from its vehicle's last position, as on a trip's own page, else by the
 * timetable.
 */
export function rideNow({ ride, run, visit, now }: RideNowProps): RideNow {
  const planned = plannedNow(ride);
  if (visit && isCancelled(visit.status)) {
    return { ...planned, trust: "cancelled" };
  }
  if (visit?.expectedArrival && !visit.fromTimetable) {
    const delayMinutes = minuteOf(visit.expectedArrival) - ride.leaves;
    return {
      leaves: ride.leaves + delayMinutes,
      arrives: ride.arrives + delayMinutes,
      trust: "live",
      dataAgeSeconds: dataAgeSeconds({ visit, responseTime: now, now }),
      delayMinutes,
    };
  }
  if (!run) {
    return planned;
  }
  const { estimated, lastSeen: seen, stops } = followRun({ ...run, now });
  if (!estimated || !seen) {
    return planned;
  }
  const [leaves, arrives] = [ride.on, ride.off].map((call) => {
    const index = run.calls.findIndex(({ stopSequence }) => stopSequence === call.stopSequence);
    // A stop already behind the vehicle has no expected time: it was there as late as it is now.
    return minuteOf(stops[index]?.expected ?? new Date(call.time.getTime() + seen.delayMs));
  });
  return {
    leaves,
    arrives,
    trust: "estimated",
    dataAgeSeconds: Math.max(0, Math.round((now.getTime() - seen.recordedAt.getTime()) / 1000)),
    delayMinutes: Math.round(seen.delayMs / MINUTE_MS),
  };
}
