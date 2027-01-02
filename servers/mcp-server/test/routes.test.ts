import { expect, test } from "bun:test";
import {
  compareWays,
  dateOf,
  minuteOf,
  nextRuns,
  plannedNow,
  rideNow,
  ridesToWatch,
  routeStart,
  visitOf,
} from "../src/routes.ts";
import { toIsraelHHMM, toIsraelIso } from "../src/util/time.ts";
import type { Ride, RideTimes, WayPlan, WayRun } from "../src/routes.types.ts";
import type { StopCall } from "../src/sources/gtfs-timetable.types.ts";
import type { StopVisit } from "../src/sources/realtime.types.ts";
import type {
  ChangeCase,
  Known,
  PlanProps,
  RideNowCase,
  RideProps,
  RunsProps,
  Said,
  StartCase,
} from "./routes.test.types.ts";

/** An instant on 16 December 2026, Israel time. */
function at(time: string): Date {
  return new Date(`2026-12-16T${time}:00+02:00`);
}

/** "HH:MM" of a whole minute. */
function clock(minute: number): string {
  return toIsraelHHMM(dateOf(minute));
}

/** A planned call of line 100 at the first or second stop of a ride. */
function call(time: string): StopCall {
  return {
    stopId: "A",
    routeId: "100",
    trip: 1,
    serviceDate: "2026-12-16",
    time: at(time),
    stopSequence: 1,
    pickupType: 0,
    dropOffType: 0,
  };
}

/** One planned ride from stop A to stop B. */
function ride({ leaves, arrives, run = 1 }: RideProps): Ride {
  return {
    on: { ...call(leaves), trip: run },
    off: { ...call(arrives), trip: run, stopId: "B", stopSequence: 2 },
    leaves: minuteOf(at(leaves)),
    arrives: minuteOf(at(arrives)),
  };
}

/** A way with one ride or two. */
function planOf({ walk = 0, first, change = 0, second, walkAfter = 0 }: PlanProps): WayPlan {
  const stages = [{ walkMinutes: walk, rides: first.map(ride) }];
  return {
    stages: second ? [...stages, { walkMinutes: change, rides: second.map(ride) }] : stages,
    walkAfter,
  };
}

/** The times of each ride, as its vehicle runs. */
function timesFrom(known: Known): RideTimes {
  return (asked) => {
    const run = known[asked.on.trip];
    const late = run?.late ?? 0;
    return {
      leaves: asked.leaves + late,
      arrives: asked.arrives + late,
      trust: run?.cancelled ? "cancelled" : run ? "estimated" : "planned",
    };
  };
}

/** The next departures of a way. */
function runsOf({ plan, from = "10:00", known = {}, count = 3, taken }: RunsProps): WayRun[] {
  const way = planOf(plan);
  return nextRuns({
    plan: way,
    from: minuteOf(at(from)),
    count,
    taken: way.stages[0].rides.find(({ leaves }) => clock(leaves) === taken),
    timesOf: timesFrom(known),
  });
}

/** Departures as a rider would say them. */
function said(runs: WayRun[]): Said[] {
  return runs.map(({ leaves, arrives, status }) => ({
    leaves: clock(leaves),
    arrives: clock(arrives),
    status,
  }));
}

/** A train every half hour, then a bus every quarter of an hour, with a 2 minute walk between them. */
const TRAIN_AND_BUS: PlanProps = {
  walk: 9,
  first: [
    { leaves: "10:20", arrives: "10:45", run: 1 },
    { leaves: "10:50", arrives: "11:15", run: 2 },
    { leaves: "11:20", arrives: "11:45", run: 3 },
  ],
  change: 2,
  second: [
    { leaves: "10:40", arrives: "10:52", run: 11 },
    { leaves: "10:50", arrives: "11:02", run: 12 },
    { leaves: "11:05", arrives: "11:17", run: 13 },
    { leaves: "11:20", arrives: "11:32", run: 14 },
    { leaves: "11:50", arrives: "12:02", run: 15 },
  ],
  walkAfter: 3,
};

test("routes follow each departure to its end, with the walks around its rides", () => {
  const runs = runsOf({ plan: TRAIN_AND_BUS });
  expect(said(runs)).toEqual([
    { leaves: "10:11", arrives: "11:05", status: "ok" },
    { leaves: "10:41", arrives: "11:35", status: "ok" },
    { leaves: "11:11", arrives: "12:05", status: "ok" },
  ]);
  expect(runs[0]).toMatchObject({ walkMinutes: 14, rides: [{}, { change: { spareMinutes: 3 } }] });
});

test.each<ChangeCase>([
  {
    name: "goes as planned",
    known: {},
    says: { leaves: "10:11", arrives: "11:05", status: "ok", spare: 3 },
  },
  {
    name: "is tight with under two minutes to spare",
    known: { 1: { late: 2 } },
    says: { leaves: "10:13", arrives: "11:05", status: "tight", spare: 1 },
  },
  {
    name: "is made when the bus is as late as the train",
    known: { 1: { late: 6 }, 12: { late: 5 } },
    says: { leaves: "10:17", arrives: "11:10", status: "ok", spare: 2 },
  },
  {
    name: "is missed when the train is late, so the next bus counts",
    known: { 1: { late: 4 } },
    says: { leaves: "10:15", arrives: "11:20", status: "missed", spare: 14, instead: "10:50" },
  },
  {
    name: "counts on the next bus when its own is cancelled",
    known: { 12: { cancelled: true } },
    says: { leaves: "10:11", arrives: "11:20", status: "missed", spare: 18, instead: "10:50" },
  },
])("routes say when a change $name", ({ known, says }) => {
  const [run] = runsOf({ plan: TRAIN_AND_BUS, known });
  const change = run.rides[1].change;
  const instead = change?.instead === undefined ? {} : { instead: clock(change.instead) };
  expect({ ...said([run])[0], spare: change?.spareMinutes ?? 0, ...instead }).toEqual(says);
  expect(clock(run.plannedArrives ?? 0)).toBe("11:05");
});

test("routes keep a cancelled departure in its place, and still give as many that run", () => {
  const runs = runsOf({ plan: TRAIN_AND_BUS, known: { 1: { cancelled: true } }, count: 2 });
  expect(said(runs)).toEqual([
    { leaves: "10:11", arrives: "11:05", status: "cancelled" },
    { leaves: "10:41", arrives: "11:35", status: "ok" },
    { leaves: "11:11", arrives: "12:05", status: "ok" },
  ]);
});

test("routes leave out a departure that a later one overtakes, and the same times twice", () => {
  const plan: PlanProps = {
    first: [
      { leaves: "10:05", arrives: "11:10", run: 1 },
      { leaves: "10:15", arrives: "10:50", run: 2 },
      { leaves: "10:15", arrives: "10:50", run: 3 },
      { leaves: "10:30", arrives: "11:20", run: 4 },
    ],
  };
  expect(said(runsOf({ plan })).map(({ leaves }) => leaves)).toEqual(["10:15", "10:30"]);
});

test("routes keep a departure whose missed change lets the next one catch up with it", () => {
  const plan: PlanProps = {
    first: [
      { leaves: "10:05", arrives: "10:15", run: 1 },
      { leaves: "10:25", arrives: "10:35", run: 2 },
    ],
    second: [
      { leaves: "10:18", arrives: "10:30", run: 3 },
      { leaves: "10:38", arrives: "10:50", run: 4 },
    ],
  };
  expect(said(runsOf({ plan, known: { 1: { late: 5 } } }))).toEqual([
    { leaves: "10:10", arrives: "10:50", status: "missed" },
    { leaves: "10:25", arrives: "10:50", status: "ok" },
  ]);
});

test("routes still offer a late bus that should have left", () => {
  const plan: PlanProps = {
    first: [
      { leaves: "09:57", arrives: "10:20", run: 1 },
      { leaves: "10:27", arrives: "10:50", run: 2 },
    ],
  };
  expect(said(runsOf({ plan, known: { 1: { late: 6 } } }))[0]).toEqual({
    leaves: "10:03",
    arrives: "10:26",
    status: "ok",
  });
  expect(said(runsOf({ plan }))[0].leaves).toBe("10:27");
});

test("routes follow the departure the rider took after it left, until it gets there", () => {
  const taken = "10:20";
  const onTheWay = runsOf({ plan: TRAIN_AND_BUS, from: "10:30", taken, count: 1 });
  expect(said(onTheWay).map(({ leaves }) => leaves)).toEqual(["10:11", "10:41"]);
  const after = runsOf({ plan: TRAIN_AND_BUS, from: "11:11", taken, count: 1 });
  expect(said(after).map(({ leaves }) => leaves)).toEqual(["11:11"]);
});

test("routes have no departure when a later ride has no run left", () => {
  const plan = { ...TRAIN_AND_BUS, second: [{ leaves: "10:20", arrives: "10:32" }] };
  expect(runsOf({ plan })).toEqual([]);
});

test("routes watch the rides the timetable gives, and the one after each change", () => {
  const rides = ridesToWatch({
    plan: planOf(TRAIN_AND_BUS),
    from: minuteOf(at("10:00")),
    count: 1,
  });
  expect(rides.map(({ on }) => on.trip)).toEqual([1, 12, 13, 2, 14, 15]);
});

test("routes say which way is ahead of every other, and nothing when two are level", () => {
  const way = (arrives: string): WayRun[] =>
    runsOf({ plan: { first: [{ leaves: "10:10", arrives }] } });
  const ways = [runsOf({ plan: TRAIN_AND_BUS }), way("11:30"), way("11:40")];
  expect(compareWays(ways)).toEqual({
    arrivesFirst: 0,
    fewestChanges: undefined,
    leastWalking: undefined,
  });
  expect(compareWays([ways[0], ways[1]])).toEqual({
    arrivesFirst: 0,
    fewestChanges: 1,
    leastWalking: 1,
  });
  expect(compareWays([ways[0], []])).toEqual({});
});

test.each<StartCase>([
  { name: "now", now: "09:11", starts: "2026-12-16T09:11:00+02:00" },
  {
    name: "a time later today",
    now: "09:11",
    departAfter: "17:00",
    starts: "2026-12-16T17:00:00+02:00",
  },
  {
    name: "now, for a time just gone",
    now: "09:11",
    departAfter: "09:00",
    starts: "2026-12-16T09:11:00+02:00",
  },
  {
    name: "tomorrow, for a time hours gone",
    now: "21:00",
    departAfter: "08:00",
    starts: "2026-12-17T08:00:00+02:00",
  },
  {
    name: "another day",
    now: "09:11",
    departAfter: "08:00",
    date: "2026-12-20",
    starts: "2026-12-20T08:00:00+02:00",
  },
  {
    name: "never before now, when today is named",
    now: "21:00",
    departAfter: "08:00",
    date: "2026-12-16",
    starts: "2026-12-16T21:00:00+02:00",
  },
])("routeStart is $name", ({ now, departAfter, date, starts }) => {
  expect(toIsraelIso(routeStart({ departAfter, date, now: at(now) }))).toBe(starts);
});

/** A ride from the second stop of a run to its third, 11 km apart, 10 planned minutes a leg from 10:00. */
const CALLS = ["10:00", "10:10", "10:20"].map((time, index) => ({
  ...call(time),
  stopId: "ABC"[index],
  stopSequence: index + 1,
}));
const ON_THE_RUN: Ride = {
  on: CALLS[1],
  off: CALLS[2],
  leaves: minuteOf(at("10:10")),
  arrives: minuteOf(at("10:20")),
};
const STOPS = [32.0, 32.1, 32.2].map((lat, index) => ({
  id: "ABC"[index],
  code: "ABC"[index],
  name: "ABC"[index],
  lat,
  lon: 34.8,
  locationType: 0,
}));

test.each<RideNowCase>([
  { name: "the timetable without a vehicle", says: { trust: "planned" } },
  {
    name: "the vehicle's delay, at both stops",
    seen: { lat: 32.0, at: "10:03" },
    says: { trust: "estimated", delayMinutes: 3, dataAgeSeconds: 60 },
  },
  {
    name: "the timetable when the position is old",
    seen: { lat: 32.0, at: "09:50" },
    says: { trust: "planned" },
  },
  {
    name: "the operators' prediction before the position",
    visit: { aimed: "10:10", expected: "10:15" },
    seen: { lat: 32.0, at: "10:03" },
    says: { trust: "live", delayMinutes: 5 },
  },
  {
    name: "the planned time of a cancelled run",
    visit: { aimed: "10:10", status: "cancelled" },
    says: { trust: "cancelled" },
  },
  {
    name: "the timetable, where the feed has only that too",
    visit: { aimed: "10:10", expected: "10:10", fromTimetable: true },
    says: { trust: "planned" },
  },
])("rideNow gives $name", ({ visit, seen, says }) => {
  const feed: StopVisit[] = visit
    ? [
        {
          stopCode: "B",
          lineRef: "100",
          aimedArrival: visit.aimed ? at(visit.aimed) : undefined,
          expectedArrival: visit.expected ? at(visit.expected) : undefined,
          status: visit.status,
          fromTimetable: visit.fromTimetable,
        },
      ]
    : [];
  const vehicle = seen && {
    id: 1,
    recorded_at_time: at(seen.at).toISOString(),
    lat: seen.lat,
    lon: 34.8,
    bearing: 0,
    velocity: 30,
    distance_from_journey_start: 0,
    siri_route__line_ref: 100,
    siri_route__operator_ref: 5,
    siri_ride__journey_ref: "run",
    siri_ride__scheduled_start_time: at("10:00").toISOString(),
    siri_ride__vehicle_ref: "bus",
  };
  const now = rideNow({
    ride: ON_THE_RUN,
    run: vehicle && { calls: CALLS, stops: STOPS, vehicle },
    visit: visitOf({ ride: ON_THE_RUN, visits: feed }),
    now: at("10:04"),
  });
  const late = says.delayMinutes ?? 0;
  const planned = plannedNow(ON_THE_RUN);
  expect(now).toMatchObject({
    ...says,
    leaves: planned.leaves + late,
    arrives: planned.arrives + late,
  });
});

test("rideNow keeps the delay at a stop the vehicle already left", () => {
  const now = rideNow({
    ride: ON_THE_RUN,
    run: {
      calls: CALLS,
      stops: STOPS,
      vehicle: {
        id: 1,
        recorded_at_time: at("10:19").toISOString(),
        lat: 32.15,
        lon: 34.8,
        bearing: 0,
        velocity: 30,
        distance_from_journey_start: 0,
        siri_route__line_ref: 100,
        siri_route__operator_ref: 5,
        siri_ride__journey_ref: "run",
        siri_ride__scheduled_start_time: at("10:00").toISOString(),
        siri_ride__vehicle_ref: "bus",
      },
    },
    now: at("10:20"),
  });
  expect([clock(now.leaves), clock(now.arrives)]).toEqual(["10:14", "10:24"]);
});

test("visitOf leaves out another run of the line, and a prediction that doesn't say which run it is", () => {
  const visits: StopVisit[] = [
    { stopCode: "B", lineRef: "100", expectedArrival: at("10:10") },
    { stopCode: "B", lineRef: "100", aimedArrival: at("10:25") },
    { stopCode: "B", lineRef: "200", aimedArrival: at("10:10") },
  ];
  expect(visitOf({ ride: ON_THE_RUN, visits })).toBeUndefined();
});
