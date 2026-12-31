import { expect, test } from "bun:test";
import { StridePositions, StrideSlowError } from "../src/sources/stride-positions.ts";
import type { StrideLine } from "../src/sources/stride-positions.types.ts";
import type { StrideVehicleLocation } from "../src/sources/stride.types.ts";
import type { FakeStride, RowProps } from "./stride-positions.test.types.ts";

const NOW = new Date("2026-12-27T09:00:00Z");
const MINUTE = 60_000;
const LINE: StrideLine = { lineRef: "100", siriRouteIds: [7] };

/** A Stride position row of one vehicle trip. */
function row({ vehicle, recordedAt, lineRef = 100 }: RowProps): StrideVehicleLocation {
  return {
    id: 1,
    recorded_at_time: recordedAt.toISOString(),
    lat: 32,
    lon: 34.8,
    bearing: 0,
    velocity: 30,
    distance_from_journey_start: 0,
    siri_route__line_ref: lineRef,
    siri_route__operator_ref: 5,
    siri_ride__journey_ref: `journey-${vehicle}`,
    siri_ride__scheduled_start_time: NOW.toISOString(),
    siri_ride__vehicle_ref: vehicle,
  };
}

/** A fake Stride that answers each call with `answer()`, counting the calls. */
function fakeStride(answer: () => Promise<StrideVehicleLocation[]>): FakeStride {
  const calls: number[][] = [];
  return {
    calls,
    stride: {
      recentLocations: async ({ siriRouteIds }) => {
        calls.push(siriRouteIds);
        return await answer();
      },
    },
  };
}

/** Twenty-five lines, read in two Stride calls: ids 0 to 19, then 20 to 24. */
const TWO_CALLS: StrideLine[] = Array.from({ length: 25 }, (_entry, index) => ({
  lineRef: String(index),
  siriRouteIds: [index],
}));

/** A store over a Stride that answers for the first twenty of `TWO_CALLS` and does `second` for the rest. */
function halfAnswered(second: () => Promise<StrideVehicleLocation[]>): StridePositions {
  const fresh = row({ vehicle: "a", recordedAt: NOW, lineRef: 3 });
  return new StridePositions({
    stride: {
      recentLocations: async ({ siriRouteIds }) =>
        siriRouteIds.includes(3) ? await Promise.resolve([fresh]) : await second(),
    },
    now: () => NOW,
    pollIntervalMs: 0,
    coldWaitMs: 5,
  });
}

/** Stride's answer when no vehicle is on the line. */
async function noRows(): Promise<StrideVehicleLocation[]> {
  return await Promise.resolve([]);
}

/** Does nothing (a placeholder until a test sets the real function). */
function ignore(): void {
  // Nothing to do.
}

/** A promise that never settles: Stride taking forever. */
function never(): Promise<StrideVehicleLocation[]> {
  return new Promise(() => undefined);
}

test("StridePositions waits for a line it has never read", async () => {
  const fresh = row({ vehicle: "a", recordedAt: new Date(NOW.getTime() - MINUTE) });
  const { stride, calls } = fakeStride(async () => await Promise.resolve([fresh]));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  expect(await positions.recent([LINE])).toEqual([fresh]);
  expect(calls).toEqual([[7]]);
});

test("StridePositions answers from positions read in the last 90 seconds without asking Stride", async () => {
  let now = NOW;
  const { stride, calls } = fakeStride(async () => await Promise.resolve([]));
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0 });
  await positions.recent([LINE]);
  now = new Date(NOW.getTime() + MINUTE);
  await positions.recent([LINE]);
  expect(calls).toHaveLength(1);
});

test("StridePositions answers with the positions it has when Stride is slower than the wait", async () => {
  let now = NOW;
  const older = row({ vehicle: "a", recordedAt: new Date(NOW.getTime() - MINUTE) });
  let answer = async (): Promise<StrideVehicleLocation[]> => await Promise.resolve([older]);
  const { stride, calls } = fakeStride(async () => await answer());
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0, waitMs: 5 });
  await positions.recent([LINE]);
  answer = never;
  now = new Date(NOW.getTime() + 2 * MINUTE);
  expect(await positions.recent([LINE])).toEqual([older]);
  expect(calls).toHaveLength(2);
});

test("StridePositions keeps Stride's late answer for the next request", async () => {
  let now = NOW;
  let deliver: (rows: StrideVehicleLocation[]) => void = ignore;
  let answer = noRows;
  const { stride, calls } = fakeStride(async () => await answer());
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0, waitMs: 5 });
  await positions.recent([LINE]);
  const late = new Promise<StrideVehicleLocation[]>((resolve) => {
    deliver = resolve;
  });
  answer = async () => await late;
  now = new Date(NOW.getTime() + 2 * MINUTE);
  await positions.recent([LINE]);
  const newer = row({ vehicle: "b", recordedAt: new Date(now.getTime() - MINUTE) });
  deliver([newer]);
  await Bun.sleep(0);
  expect(await positions.recent([LINE])).toEqual([newer]);
  expect(calls).toHaveLength(2);
});

test("StridePositions fails when Stride fails for a line it has never read", async () => {
  const { stride } = fakeStride(async () => await Promise.reject(new Error("Stride timed out")));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  let error: unknown;
  try {
    await positions.recent([LINE]);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(Error);
});

test("StridePositions answers with the positions it has when Stride fails", async () => {
  let now = NOW;
  const older = row({ vehicle: "a", recordedAt: new Date(NOW.getTime() - MINUTE) });
  let failing = false;
  const { stride } = fakeStride(async () =>
    failing ? await Promise.reject(new Error("Stride timed out")) : await Promise.resolve([older]),
  );
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0 });
  await positions.recent([LINE]);
  failing = true;
  now = new Date(NOW.getTime() + 2 * MINUTE);
  expect(await positions.recent([LINE])).toEqual([older]);
});

test("StridePositions leaves out positions more than ten minutes old", async () => {
  let now = NOW;
  const aging = row({ vehicle: "a", recordedAt: new Date(NOW.getTime() - 5 * MINUTE) });
  let answer = async (): Promise<StrideVehicleLocation[]> => await Promise.resolve([aging]);
  const { stride } = fakeStride(async () => await answer());
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0, waitMs: 5 });
  await positions.recent([LINE]);
  answer = never;
  now = new Date(NOW.getTime() + 6 * MINUTE);
  expect(await positions.recent([LINE])).toEqual([]);
});

test("StridePositions keeps only the newest position of each trip", async () => {
  const newest = row({ vehicle: "a", recordedAt: new Date(NOW.getTime() - MINUTE) });
  const older = row({ vehicle: "a", recordedAt: new Date(NOW.getTime() - 3 * MINUTE) });
  const { stride } = fakeStride(async () => await Promise.resolve([newest, older]));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  expect(await positions.recent([LINE])).toEqual([newest]);
});

test("StridePositions gives each line only its own positions", async () => {
  const other = row({ vehicle: "b", recordedAt: new Date(NOW.getTime() - MINUTE), lineRef: 200 });
  const { stride } = fakeStride(async () => await Promise.resolve([other]));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  expect(await positions.recent([LINE])).toEqual([]);
});

test("StridePositions joins a read already in progress instead of asking twice", async () => {
  const { stride, calls } = fakeStride(async () => await Promise.resolve([]));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  await Promise.all([positions.recent([LINE]), positions.recent([LINE])]);
  expect(calls).toHaveLength(1);
});

test("StridePositions reads at most twenty lines in one Stride call", async () => {
  const lines = Array.from({ length: 25 }, (_entry, index) => ({
    lineRef: String(index),
    siriRouteIds: [index],
  }));
  const { stride, calls } = fakeStride(async () => await Promise.resolve([]));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  await positions.recent(lines);
  expect(calls.map((ids) => ids.length)).toEqual([20, 5]);
});

test("StridePositions asks Stride nothing for a line it has no ids for", async () => {
  const { stride, calls } = fakeStride(async () => await Promise.resolve([]));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  expect(await positions.recent([{ lineRef: "300", siriRouteIds: [] }])).toEqual([]);
  expect(calls).toEqual([]);
});

test("StridePositions polls the lines asked about in the last minute", async () => {
  let now = NOW;
  const { stride, calls } = fakeStride(async () => await Promise.resolve([]));
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0 });
  await positions.recent([LINE]);
  now = new Date(NOW.getTime() + MINUTE);
  await positions.poll();
  expect(calls).toEqual([[7], [7]]);
});

test("StridePositions forgets a line nobody asked about for 15 minutes", async () => {
  let now = NOW;
  const { stride, calls } = fakeStride(async () => await Promise.resolve([]));
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0 });
  await positions.recent([LINE]);
  now = new Date(NOW.getTime() + 16 * MINUTE);
  await positions.poll();
  expect([positions.size, calls.length]).toEqual([0, 1]);
});

test("StridePositions says when the newest position it holds was recorded, even one too old to use", async () => {
  const recordedAt = new Date(NOW.getTime() - 15 * MINUTE);
  const old = row({ vehicle: "a", recordedAt });
  const { stride } = fakeStride(async () => await Promise.resolve([old]));
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  expect(await positions.recent([LINE])).toEqual([]);
  expect(positions.newest([LINE])).toEqual(recordedAt);
});

test("StridePositions has no newest position for a line nobody on it reported", () => {
  const { stride } = fakeStride(noRows);
  const positions = new StridePositions({ stride, now: () => NOW, pollIntervalMs: 0 });
  expect(positions.newest([LINE])).toBeUndefined();
});

test("StridePositions reads half an hour of positions", async () => {
  const windows: number[] = [];
  const positions = new StridePositions({
    stride: {
      recentLocations: async ({ sinceUtc, untilUtc }) => {
        windows.push((untilUtc.getTime() - sinceUtc.getTime()) / MINUTE);
        return await noRows();
      },
    },
    now: () => NOW,
    pollIntervalMs: 0,
  });
  await positions.recent([LINE]);
  expect(windows).toEqual([30]);
});

test("StridePositions stops waiting for a line it has never read after the cold wait, and keeps the late answer", async () => {
  let deliver: (rows: StrideVehicleLocation[]) => void = ignore;
  const late = new Promise<StrideVehicleLocation[]>((resolve) => {
    deliver = resolve;
  });
  const { stride, calls } = fakeStride(async () => await late);
  const positions = new StridePositions({
    stride,
    now: () => NOW,
    pollIntervalMs: 0,
    coldWaitMs: 5,
  });
  let error: unknown;
  try {
    await positions.recent([LINE]);
  } catch (caught) {
    error = caught;
  }
  const fresh = row({ vehicle: "a", recordedAt: new Date(NOW.getTime() - MINUTE) });
  deliver([fresh]);
  await Bun.sleep(0);
  expect([error instanceof StrideSlowError, await positions.recent([LINE]), calls.length]).toEqual([
    true,
    [fresh],
    1,
  ]);
});

test.each([
  ["fails", async () => await Promise.reject(new Error("HTTP 500"))],
  ["is slow", never],
])(
  "StridePositions answers with the lines it could read when Stride %s for the others",
  async (_name, second) => {
    const positions = halfAnswered(second);
    const recent = await positions.recent(TWO_CALLS);
    expect(recent.map((position) => position.siri_ride__vehicle_ref)).toEqual(["a"]);
    expect(positions.unread(TWO_CALLS)).toBe(5);
  },
);

test("StridePositions counts a line as unread once Stride has not answered for ten minutes", async () => {
  let now = NOW;
  let failing = false;
  const { stride } = fakeStride(async () =>
    failing ? await Promise.reject(new Error("HTTP 500")) : await noRows(),
  );
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0 });
  await positions.recent([LINE]);
  failing = true;
  now = new Date(NOW.getTime() + 9 * MINUTE);
  await positions.recent([LINE]);
  const before = positions.unread([LINE]);
  now = new Date(NOW.getTime() + 10 * MINUTE);
  await positions.recent([LINE]);
  expect([before, positions.unread([LINE])]).toEqual([0, 1]);
});

test("StridePositions sends its background reads one at a time, and goes on after one fails", async () => {
  let now = NOW;
  let failing = false;
  let open = 0;
  let mostOpen = 0;
  const { stride, calls } = fakeStride(async () => {
    open++;
    mostOpen = Math.max(mostOpen, open);
    await Bun.sleep(0);
    open--;
    return failing ? await Promise.reject(new Error("HTTP 500")) : [];
  });
  const positions = new StridePositions({ stride, now: () => now, pollIntervalMs: 0 });
  await positions.recent(TWO_CALLS);
  mostOpen = 0;
  calls.length = 0;
  failing = true;
  now = new Date(NOW.getTime() + MINUTE);
  await positions.poll();
  expect([calls.map((ids) => ids.length), mostOpen]).toEqual([[20, 5], 1]);
});

test("StridePositions keeps reading in the background after a failed round", async () => {
  let deliver: () => void = ignore;
  const thirdCall = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  const { stride, calls } = fakeStride(async () => {
    if (calls.length === 3) {
      deliver();
    }
    return calls.length === 2 ? await Promise.reject(new Error("HTTP 500")) : [];
  });
  const positions = new StridePositions({ stride, pollIntervalMs: 4 });
  await positions.recent([LINE]);
  await thirdCall;
  expect(calls.length).toBeGreaterThanOrEqual(3);
});
