import { expect, test } from "bun:test";
import { closestToNow, followRun, pickAroundNow, pickByTime, vehicleOfRun } from "../src/trip.ts";
import { toIsraelHHMM } from "../src/util/time.ts";
import type { Stop } from "../src/sources/gtfs-static.types.ts";
import type { StopCall } from "../src/sources/gtfs-timetable.types.ts";
import type { StrideVehicleLocation } from "../src/sources/stride.types.ts";
import type {
  AroundNowCase,
  CallProps,
  ClosestCase,
  PositionProps,
  ProgressCase,
} from "./trip.test.types.ts";

/** An instant on 16 December 2026, Israel time. */
function at(time: string): Date {
  return new Date(`2026-12-16T${time}:00+02:00`);
}

/** A planned call of line 100. */
function call({ stopId, sequence, time }: CallProps): StopCall {
  return {
    stopId,
    routeId: "100",
    trip: 1,
    serviceDate: "2026-12-16",
    time: at(time),
    stopSequence: sequence,
    pickupType: 0,
    dropOffType: 0,
  };
}

/** Stops A, B and C up a meridian, about 11 km apart, 10 planned minutes a leg from 08:00. */
const calls = [
  call({ stopId: "A", sequence: 1, time: "08:00" }),
  call({ stopId: "B", sequence: 2, time: "08:10" }),
  call({ stopId: "C", sequence: 3, time: "08:20" }),
];
const stops: Stop[] = [32.0, 32.1, 32.2].map((lat, index) => ({
  id: "ABC"[index],
  code: "ABC"[index],
  name: "ABC"[index],
  lat,
  lon: 34.8,
  locationType: 0,
}));

/** A Stride position of line 100. */
function position({
  vehicle,
  lat = 32.0,
  recordedAt,
  start,
}: PositionProps): StrideVehicleLocation {
  return {
    id: 1,
    recorded_at_time: at(recordedAt).toISOString(),
    lat,
    lon: 34.8,
    bearing: 0,
    velocity: 30,
    distance_from_journey_start: 0,
    siri_route__line_ref: 100,
    siri_route__operator_ref: 5,
    siri_ride__journey_ref: vehicle,
    siri_ride__scheduled_start_time: at(start).toISOString(),
    siri_ride__vehicle_ref: vehicle,
  };
}

test.each<ClosestCase>([
  { now: "2026-12-16T08:10:00+02:00", time: "07:42", wanted: "2026-12-16T07:42:00+02:00" },
  { now: "2026-12-16T00:20:00+02:00", time: "23:50", wanted: "2026-12-15T23:50:00+02:00" },
  { now: "2026-12-16T23:40:00+02:00", time: "00:10", wanted: "2026-12-17T00:10:00+02:00" },
])("closestToNow reads $time at $now as the nearest one", ({ now, time, wanted }) => {
  expect(closestToNow({ time, now: new Date(now) })).toEqual(new Date(wanted));
});

test("pickByTime takes the nearest run, at most half an hour away", () => {
  expect([
    pickByTime({ calls, wanted: at("08:13") })?.stopId,
    pickByTime({ calls, wanted: at("08:50") })?.stopId,
    pickByTime({ calls, wanted: at("08:51") })?.stopId,
  ]).toEqual(["B", "C", undefined]);
});

test.each<AroundNowCase>([
  { name: "the newest run under way", now: "08:15", rideMinutes: 40, picked: "08:10" },
  { name: "the next run when none is under way", now: "07:30", rideMinutes: 40, picked: "08:00" },
  { name: "the last run when none is left", now: "11:00", rideMinutes: 40, picked: "08:20" },
  { name: "at a stop, the next one there", now: "08:13", rideMinutes: 0, picked: "08:20" },
  { name: "at a stop, one due a minute ago", now: "08:11", rideMinutes: 0, picked: "08:10" },
])("pickAroundNow takes $name", ({ now, rideMinutes, picked }) => {
  const run = pickAroundNow({ calls, now: at(now), rideMs: rideMinutes * 60_000 });
  expect(run?.time).toEqual(at(picked));
});

test("vehicleOfRun takes the newest position of the run's own vehicle", () => {
  const positions = [
    position({ vehicle: "earlier-run", recordedAt: "08:14", start: "07:50" }),
    position({ vehicle: "older", recordedAt: "08:10", start: "08:00" }),
    position({ vehicle: "newest", recordedAt: "08:12", start: "08:01" }),
    position({ vehicle: "clock-ahead", recordedAt: "11:12", start: "08:00" }),
  ];
  const starts = [at("07:50"), at("08:00"), at("08:10")];
  const now = at("08:15");
  expect([
    vehicleOfRun({ positions, start: at("08:00"), starts, now })?.siri_ride__vehicle_ref,
    vehicleOfRun({ positions, start: at("08:10"), starts, now }),
  ]).toEqual(["newest", undefined]);
});

test.each<ProgressCase>([
  {
    name: "late, between two stops: the delay goes on",
    now: "08:12",
    seen: { lat: 32.05, at: "08:10" },
    state: "running",
    estimated: true,
    passed: [true, false, false],
    expected: [undefined, "08:15", "08:25"],
  },
  {
    name: "ahead of time: the stops ahead come earlier",
    now: "08:09",
    seen: { lat: 32.1, at: "08:08" },
    state: "running",
    estimated: true,
    passed: [true, false, false],
    expected: [undefined, "08:09", "08:18"],
  },
  {
    name: "waiting at the first stop: on time",
    now: "07:56",
    seen: { lat: 32.0, at: "07:55" },
    state: "not_started",
    estimated: true,
    passed: [false, false, false],
    expected: ["08:00", "08:10", "08:20"],
  },
  {
    name: "seen too long ago: no expected times, but its delay says what it has passed",
    now: "08:14",
    seen: { lat: 32.0, at: "08:02" },
    state: "running",
    estimated: false,
    passed: [true, true, false],
    expected: [undefined, undefined, undefined],
  },
  {
    name: "never seen: the timetable",
    now: "08:12",
    state: "running",
    estimated: false,
    passed: [true, true, false],
    expected: [undefined, undefined, undefined],
  },
  {
    name: "at its last stop minutes ago: finished",
    now: "08:30",
    seen: { lat: 32.2, at: "08:24" },
    state: "finished",
    estimated: true,
    passed: [true, true, true],
    expected: [undefined, undefined, undefined],
  },
])("followRun $name", ({ now, seen, state, estimated, passed, expected }) => {
  const vehicle = seen
    ? position({ vehicle: "bus", lat: seen.lat, recordedAt: seen.at, start: "08:00" })
    : undefined;
  const progress = followRun({ calls, stops, vehicle, now: at(now) });
  expect({
    state: progress.state,
    estimated: progress.estimated,
    passed: progress.stops.map((stop) => stop.passed),
    expected: progress.stops.map((stop) => stop.expected && toIsraelHHMM(stop.expected)),
  }).toEqual({ state, estimated, passed, expected });
});

test("followRun can't place a vehicle kilometres off the route, so it says nothing of it", () => {
  const vehicle = position({ vehicle: "depot", lat: 31.5, recordedAt: "08:10", start: "08:00" });
  const progress = followRun({ calls, stops, vehicle, now: at("08:12") });
  expect([progress.lastSeen, progress.estimated]).toEqual([undefined, false]);
});
