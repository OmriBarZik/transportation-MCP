import { expect, test } from "bun:test";
import { StopNotFoundError } from "../src/sources/realtime-errors.ts";
import {
  STRIDE_NOTE,
  StrideArrivalsProvider,
  matchCall,
  strideBehindNote,
  stridePartNote,
} from "../src/sources/stride-arrivals.ts";
import { StridePositions } from "../src/sources/stride-positions.ts";
import type { Stop } from "../src/sources/gtfs-static.types.ts";
import type { PatternStop, StopCall } from "../src/sources/gtfs-timetable.types.ts";
import type { StrideSiriRoute, StrideVehicleLocation } from "../src/sources/stride.types.ts";
import type {
  LocationProps,
  MakeProviderProps,
  StopProps,
  StrideCalls,
} from "./stride-arrivals.test.types.ts";

const NOW = new Date("2026-12-25T09:00:00Z");
const MINUTE = 60_000;

/** A stop of the made-up line 100: A, B, C along a meridian, about 1.1 km apart. */
function stop({ id, lat }: StopProps): Stop {
  return { id, code: id, name: id, lat, lon: 34.8, locationType: 0 };
}

const stops = new Map([
  ["A", stop({ id: "A", lat: 32.0 })],
  ["B", stop({ id: "B", lat: 32.01 })],
  ["C", stop({ id: "C", lat: 32.02 })],
]);

/** Line 100's sample trip: A at 0, B at 5 minutes, C at 10. */
const pattern: PatternStop[] = [
  { stopId: "A", secondsFromStart: 0, stopSequence: 1, pickupType: 0, dropOffType: 0 },
  { stopId: "B", secondsFromStart: 300, stopSequence: 2, pickupType: 0, dropOffType: 0 },
  { stopId: "C", secondsFromStart: 600, stopSequence: 3, pickupType: 0, dropOffType: 0 },
];

/** Planned calls at B and C: trips that start at 08:50 and 09:00 (UTC), at B 5 and at C 10 minutes later. */
const calls: StopCall[] = [8 * 60 + 50, 9 * 60].flatMap((minutes) =>
  [
    { stopId: "B", stopSequence: 2, offset: 5 },
    { stopId: "C", stopSequence: 3, offset: 10 },
  ].map(({ stopId, stopSequence, offset }) => ({
    stopId,
    routeId: "100",
    trip: Math.floor(minutes / 10),
    serviceDate: "2026-12-25",
    time: new Date(Date.UTC(2026, 11, 25, 0, minutes + offset)),
    stopSequence,
    pickupType: 0,
    dropOffType: 0,
  })),
);

/** A Stride position row of line 100. */
function location({ vehicle, lat, lon, recordedAt, start }: LocationProps): StrideVehicleLocation {
  return {
    id: 1,
    recorded_at_time: recordedAt.toISOString(),
    lat,
    lon,
    bearing: 0,
    velocity: 30,
    distance_from_journey_start: 0,
    siri_route__line_ref: 100,
    siri_route__operator_ref: 5,
    siri_ride__journey_ref: `journey-${vehicle}`,
    siri_ride__scheduled_start_time: start.toISOString(),
    siri_ride__vehicle_ref: vehicle,
  };
}

/** A planned call of line 200 (a train, say) at C. */
const TRAIN: StopCall = {
  stopId: "C",
  routeId: "200",
  trip: 99,
  serviceDate: "2026-12-25",
  time: new Date("2026-12-25T09:20:00Z"),
  stopSequence: 4,
  pickupType: 0,
  dropOffType: 0,
};

/** A bus of line 100 at B two minutes ago, five planned minutes from C. */
const LATE_BUS = location({
  vehicle: "late",
  lat: 32.0101,
  lon: 34.8,
  recordedAt: new Date(NOW.getTime() - 2 * MINUTE),
  start: new Date("2026-12-25T08:50:00Z"),
});

/** A provider over fakes for the GTFS, the timetable and Stride, counting the Stride calls. */
function makeProvider({
  rows,
  now,
  clock,
  siriRoutes,
  extraCalls = [],
  coldWaitMs,
  locations,
}: MakeProviderProps): {
  provider: StrideArrivalsProvider;
  strideCalls: StrideCalls;
} {
  const strideCalls: StrideCalls = { routes: 0, locations: 0 };
  const clockOrNow = clock ?? ((): Date => now);
  const stride = {
    siriRoutes: async (): Promise<StrideSiriRoute[]> => {
      strideCalls.routes++;
      return await (siriRoutes?.() ?? Promise.resolve([{ id: 7, line_ref: 100, operator_ref: 5 }]));
    },
    recentLocations: async (): Promise<StrideVehicleLocation[]> => {
      strideCalls.locations++;
      return await (locations?.() ?? Promise.resolve(rows));
    },
  };
  const provider = new StrideArrivalsProvider({
    now: clockOrNow,
    siriRouteTtlMs: 5 * MINUTE,
    coldWaitMs,
    gtfs: {
      stopIds: (code: string) => (stops.has(code) ? [code] : []),
      stopsById: stops,
      getRoute: () => undefined,
    },
    timetable: {
      callsBetween: async ({ stopId, from, to }) =>
        await Promise.resolve(
          [...calls, ...extraCalls].filter(
            (call) => call.stopId === stopId && call.time >= from && call.time <= to,
          ),
        ),
      routePattern: async () => await Promise.resolve(pattern),
    },
    stride,
    positions: new StridePositions({ stride, now: clockOrNow, pollIntervalMs: 0 }),
  });
  return { provider, strideCalls };
}

test("matchCall picks the planned call the trip's start time leads to", () => {
  const callsAtC = calls.filter((call) => call.stopId === "C");
  const matched = matchCall({ calls: callsAtC, pattern, start: new Date("2026-12-25T09:00:00Z") });
  expect(matched?.call.time.toISOString()).toBe("2026-12-25T09:10:00.000Z");
  expect(matched?.patternIndex).toBe(2);
  expect(
    matchCall({ calls: callsAtC, pattern, start: new Date("2026-12-25T12:00:00Z") }),
  ).toBeUndefined();
});

test("StrideArrivalsProvider adds the planned time from the bus's nearest stop to its last position", async () => {
  const recordedAt = new Date(NOW.getTime() - 2 * MINUTE);
  const rows = [
    // At B two minutes ago, trip of 08:50: five planned minutes from C.
    location({
      vehicle: "late",
      lat: 32.0101,
      lon: 34.8,
      recordedAt,
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.note).toBe(STRIDE_NOTE);
  expect(result.visits).toHaveLength(1);
  const [visit] = result.visits;
  expect(visit.expectedArrival?.toISOString()).toBe("2026-12-25T09:03:00.000Z");
  expect(visit.aimedArrival?.toISOString()).toBe("2026-12-25T09:00:00.000Z");
  expect(visit.recordedAt?.toISOString()).toBe(recordedAt.toISOString());
  expect(visit.lineRef).toBe("100");
  expect(visit.vehicleRef).toBe("late");
});

test("StrideArrivalsProvider counts how far a vehicle got between two stops", async () => {
  const rows = [
    // Half way from A to B: 2.5 planned minutes from B, 7.5 from C.
    location({
      vehicle: "between",
      lat: 32.005,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() - 2 * MINUTE),
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.visits[0]?.expectedArrival?.toISOString()).toBe("2026-12-25T09:05:30.000Z");
});

test("StrideArrivalsProvider waits for a bus at its first stop to leave at its start time", async () => {
  const rows = [
    location({
      vehicle: "waiting",
      lat: 32.0,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() - 6 * MINUTE),
      start: new Date("2026-12-25T09:00:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: new Date(NOW.getTime() - 5 * MINUTE) });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.visits[0]?.expectedArrival?.toISOString()).toBe("2026-12-25T09:10:00.000Z");
});

test("StrideArrivalsProvider leaves out a bus far off its line", async () => {
  const rows = [
    // Tens of kilometres from every stop of the line (a depot, or bad GPS).
    location({
      vehicle: "depot",
      lat: 31.5,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() - MINUTE),
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.visits).toEqual([]);
});

test("StrideArrivalsProvider shows a bus due within the last minute as due now", async () => {
  const rows = [
    // At B 5.5 minutes ago, five planned minutes from C: due 30 seconds ago.
    location({
      vehicle: "due",
      lat: 32.01,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() - 5.5 * MINUTE),
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.visits[0]?.expectedArrival?.toISOString()).toBe(NOW.toISOString());
});

test("StrideArrivalsProvider leaves out a bus whose estimate passed minutes ago", async () => {
  const rows = [
    // At C itself four minutes ago: it has most likely left since.
    location({
      vehicle: "left",
      lat: 32.02,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() - 4 * MINUTE),
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.visits).toEqual([]);
});

test("StrideArrivalsProvider leaves out a bus whose nearest stop comes after the stop asked about", async () => {
  const rows = [
    location({
      vehicle: "gone",
      lat: 32.02,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() - MINUTE),
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "B", previewMinutes: 90 });
  expect(result.visits).toEqual([]);
});

test("StrideArrivalsProvider.linePositions gives older positions too, from the same store", async () => {
  const seen = location({
    vehicle: "quiet",
    lat: 32.01,
    lon: 34.8,
    recordedAt: new Date(NOW.getTime() - 25 * MINUTE),
    start: new Date("2026-12-25T08:50:00Z"),
  });
  const { provider, strideCalls } = makeProvider({ rows: [seen], now: NOW });
  // Too old to estimate an arrival from, but it still says where the bus was.
  const arrivals = await provider.getStopVisits({ stopCode: "C", previewMinutes: 5 });
  expect(arrivals.visits.filter((visit) => visit.vehicleRef)).toEqual([]);
  expect(await provider.linePositions("100")).toEqual([seen]);
  expect(strideCalls).toEqual({ routes: 1, locations: 1 });
});

test("StrideArrivalsProvider reads a stop's positions once, then answers from the store", async () => {
  const { provider, strideCalls } = makeProvider({ rows: [], now: NOW });
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  // Another window and another stop of the same line: nothing new to read.
  await provider.getStopVisits({ stopCode: "B", previewMinutes: 60 });
  expect(strideCalls).toEqual({ routes: 1, locations: 1 });
});

test("StrideArrivalsProvider asks Stride only for the lines wanted", async () => {
  const { provider, strideCalls } = makeProvider({ rows: [], now: NOW });
  const other = await provider.getStopVisits({
    stopCode: "C",
    previewMinutes: 90,
    lineRefs: ["200"],
  });
  expect([other.visits, strideCalls]).toEqual([[], { routes: 0, locations: 0 }]);
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 90, lineRefs: ["100"] });
  expect(strideCalls).toEqual({ routes: 1, locations: 1 });
});

test("StrideArrivalsProvider ignores a position recorded after now (a vehicle's clock is off)", async () => {
  const rows = [
    location({
      vehicle: "future",
      lat: 32.0101,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() + 9 * 3_600_000),
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.visits).toEqual([]);
});

test("StrideArrivalsProvider says an unknown stop code is unknown", async () => {
  const { provider } = makeProvider({ rows: [], now: NOW });
  let error: unknown;
  try {
    await provider.getStopVisits({ stopCode: "999999", previewMinutes: 90 });
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(StopNotFoundError);
});

test("StrideArrivalsProvider answers with known line ids after they expire, refreshing them in the background", async () => {
  let now = NOW;
  let stalled = false;
  const { provider, strideCalls } = makeProvider({
    rows: [],
    now: NOW,
    clock: () => now,
    // Once the ids are known, Stride's line list stops answering.
    siriRoutes: () => (stalled ? new Promise<StrideSiriRoute[]>(() => undefined) : undefined),
  });
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  stalled = true;
  now = new Date(NOW.getTime() + 6 * MINUTE);
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 60 });
  expect(result.stopCode).toBe("C");
  expect(strideCalls.routes).toBe(2);
});

test("StrideArrivalsProvider keeps the old line ids for a while when their background refresh fails", async () => {
  let now = NOW;
  let failing = false;
  const { provider, strideCalls } = makeProvider({
    rows: [],
    now: NOW,
    clock: () => now,
    siriRoutes: () => (failing ? Promise.reject(new Error("Stride timed out")) : undefined),
  });
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  failing = true;
  now = new Date(NOW.getTime() + 6 * MINUTE);
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 60 });
  await Bun.sleep(0);
  now = new Date(now.getTime() + 2 * MINUTE);
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 30 });
  expect(strideCalls.routes).toBe(2);
});

test("StrideArrivalsProvider lists the planned times when every position is too old to estimate from", async () => {
  const newestPosition = new Date(NOW.getTime() - 15 * MINUTE);
  const rows = [
    location({
      vehicle: "behind",
      lat: 32.0101,
      lon: 34.8,
      recordedAt: newestPosition,
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  const { provider } = makeProvider({ rows, now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect({
    times: result.visits.map((visit) => visit.expectedArrival?.toISOString()),
    vehicles: result.visits.map((visit) => visit.vehicleRef),
    note: result.note,
    liveBehind: result.liveBehind,
    responseTime: result.responseTime,
  }).toEqual({
    times: ["2026-12-25T09:00:00.000Z", "2026-12-25T09:10:00.000Z"],
    vehicles: [undefined, undefined],
    note: strideBehindNote({ newestPosition, now: NOW }),
    liveBehind: { newestPosition },
    responseTime: newestPosition,
  });
});

test("StrideArrivalsProvider lists the planned times and says live data is missing when no bus reported", async () => {
  const { provider } = makeProvider({ rows: [], now: NOW });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect([result.visits.length, result.liveBehind, result.note]).toEqual([
    2,
    { newestPosition: undefined },
    strideBehindNote({ now: NOW }),
  ]);
});

test("strideBehindNote says how far behind the newest position is", () => {
  expect(
    strideBehindNote({ newestPosition: new Date(NOW.getTime() - 15 * MINUTE), now: NOW }),
  ).toContain("from 10:45, 15 minutes ago");
});

test("StrideArrivalsProvider lists a line with no recent position at its planned times, next to the estimates", async () => {
  const rows = [
    location({
      vehicle: "late",
      lat: 32.0101,
      lon: 34.8,
      recordedAt: new Date(NOW.getTime() - 2 * MINUTE),
      start: new Date("2026-12-25T08:50:00Z"),
    }),
  ];
  // Line 200 has no position Stride could give.
  const { provider } = makeProvider({ rows, now: NOW, extraCalls: [TRAIN] });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(
    result.visits.map((visit) => [
      visit.lineRef,
      visit.vehicleRef,
      visit.expectedArrival?.toISOString(),
    ]),
  ).toEqual([
    ["100", "late", "2026-12-25T09:03:00.000Z"],
    ["200", undefined, "2026-12-25T09:20:00.000Z"],
  ]);
  expect([result.note, result.liveBehind]).toEqual([STRIDE_NOTE, undefined]);
});

test("StrideArrivalsProvider lists the planned times and says live data is unavailable when Stride fails", async () => {
  const { provider } = makeProvider({
    rows: [],
    now: NOW,
    siriRoutes: () => Promise.reject(new Error("Stride timed out after 15000 ms")),
  });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect([result.visits.length, result.liveBehind, result.note]).toEqual([
    2,
    { unavailable: true },
    strideBehindNote({ now: NOW, unavailable: true }),
  ]);
});

test("StrideArrivalsProvider stops waiting for Stride's line ids after the cold wait and lists the planned times", async () => {
  const { provider } = makeProvider({
    rows: [],
    now: NOW,
    siriRoutes: () => new Promise<StrideSiriRoute[]>(() => undefined),
    coldWaitMs: 5,
  });
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect([result.visits.length, result.liveBehind]).toEqual([2, { unavailable: true }]);
});

test("strideBehindNote speaks of vehicles, not only buses, since trains are listed too", () => {
  const notes = [
    strideBehindNote({ newestPosition: new Date(NOW.getTime() - 15 * MINUTE), now: NOW }),
    strideBehindNote({ now: NOW }),
    strideBehindNote({ now: NOW, unavailable: true }),
    STRIDE_NOTE,
  ];
  expect(notes.filter((note) => /\bbus position|buses may|bus's/.test(note))).toEqual([]);
});

test("StrideArrivalsProvider keeps the live estimates when Stride fails only for a line it never looked up", async () => {
  let failing = false;
  const { provider } = makeProvider({
    rows: [LATE_BUS],
    now: NOW,
    extraCalls: [TRAIN],
    siriRoutes: () => (failing ? Promise.reject(new Error("HTTP 500")) : undefined),
  });
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 90, lineRefs: ["100"] });
  failing = true;
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect(result.visits.map((visit) => [visit.lineRef, visit.vehicleRef])).toEqual([
    ["100", "late"],
    ["200", undefined],
  ]);
  expect([result.note, result.liveBehind]).toEqual([
    stridePartNote({ unread: 1, lines: 2 }),
    undefined,
  ]);
});

test("StrideArrivalsProvider says live data is unavailable, not that no vehicle reported, once Stride stops answering", async () => {
  let now = NOW;
  let failing = false;
  const { provider } = makeProvider({
    rows: [],
    now: NOW,
    clock: () => now,
    locations: () => (failing ? Promise.reject(new Error("HTTP 500")) : undefined),
  });
  now = new Date(NOW.getTime() - 11 * MINUTE);
  await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  failing = true;
  now = NOW;
  const result = await provider.getStopVisits({ stopCode: "C", previewMinutes: 90 });
  expect([result.visits.length, result.liveBehind, result.note]).toEqual([
    2,
    { unavailable: true },
    strideBehindNote({ now: NOW, unavailable: true }),
  ]);
});

test("StrideArrivalsProvider.linePositions fails, rather than give no vehicles, once Stride stops answering", async () => {
  let now = NOW;
  let failing = false;
  const { provider } = makeProvider({
    rows: [],
    now: NOW,
    clock: () => now,
    locations: () => (failing ? Promise.reject(new Error("HTTP 500")) : undefined),
  });
  expect(await provider.linePositions("100")).toEqual([]);
  failing = true;
  now = new Date(NOW.getTime() + 11 * MINUTE);
  let error: unknown;
  try {
    await provider.linePositions("100");
  } catch (caught) {
    error = caught;
  }
  expect(error instanceof Error ? error.message : "").toContain("has not answered for this line");
});
