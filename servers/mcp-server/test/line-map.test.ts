import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { lineMap } from "../src/tools/line-map.ts";
import type { LineMapService } from "../src/tools/line-map.types.ts";
import type { AskedForVehicles, FakeLinesProps, LineMapDayCase } from "./line-map.test.types.ts";

const STOPS = [{ seq: 1, stop_code: "21486", lat: 32.04769, lon: 34.81378 }];
const VEHICLES = [
  { vehicle: "7612345", lat: 32.0765, lon: 34.8016, trip_scheduled_start: "07:38" },
];

beforeAll(() => {
  // Wednesday, just after midnight in Israel, still Tuesday in UTC.
  setSystemTime(new Date("2026-12-16T00:30:00+02:00"));
});

afterAll(() => {
  setSystemTime();
});

/** A service with one line: it keeps what was asked of it, or fails to find vehicles. */
function fakeLines({ fail = false, asked = [] }: FakeLinesProps): LineMapService {
  return {
    getLineStops: async () =>
      await Promise.resolve({ line: { line_ref: "28855" }, stop_count: 1, stops: STOPS }),
    getLineVehicles: async (args) => {
      asked.push(args);
      if (fail) {
        throw new Error("Stride is down");
      }
      return await Promise.resolve({ now: "2026-12-16T00:30:00+02:00", vehicles: VEHICLES });
    },
  };
}

test("lineMap adds the line's vehicles to its stops, in the view's language", async () => {
  expect(
    await lineMap({ service: fakeLines({}), args: { line_ref: "28855", language: "he" } }),
  ).toEqual({
    line: { line_ref: "28855" },
    stop_count: 1,
    stops: STOPS,
    now: "2026-12-16T00:30:00+02:00",
    vehicles: VEHICLES,
    view_language: "he",
  });
});

test.each<LineMapDayCase>([
  {
    name: "asks for vehicles today",
    args: { line_ref: "28855", date: "2026-12-16" },
    asked: [{ line_ref: "28855", minutes_back: 10 }],
  },
  {
    name: "asks for none on another day",
    args: { line_ref: "28855", date: "2026-12-15" },
    asked: [],
  },
])("lineMap $name", async ({ args, asked }) => {
  const seen: AskedForVehicles[] = [];
  await lineMap({ service: fakeLines({ asked: seen }), args });
  expect(seen).toEqual(asked);
});

test("lineMap still shows the stops when the vehicles can't be read", async () => {
  const data = await lineMap({ service: fakeLines({ fail: true }), args: { line_ref: "28855" } });
  expect(data).toMatchObject({ stops: STOPS, live_data_unavailable: true });
  expect(data).not.toHaveProperty("vehicles");
});
