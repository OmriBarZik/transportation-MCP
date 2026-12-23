import { expect, test } from "bun:test";
import { israelDate, israelLocalToUtc, parseTimestamp, toIsraelIso } from "../src/util/time.ts";

test("time utils handles winter (+02:00) and summer (+03:00)", () => {
  expect(toIsraelIso(new Date("2026-12-15T07:38:00Z"))).toBe("2026-12-15T09:38:00+02:00");
  expect(toIsraelIso(new Date("2026-07-01T07:38:00Z"))).toBe("2026-07-01T10:38:00+03:00");
});

test("time utils converts local wall clock to UTC, including GTFS >24h times", () => {
  expect(israelLocalToUtc({ date: "2026-12-15", time: "09:00" }).toISOString()).toBe(
    "2026-12-15T07:00:00.000Z",
  );
  expect(israelLocalToUtc({ date: "2026-07-01", time: "09:00" }).toISOString()).toBe(
    "2026-07-01T06:00:00.000Z",
  );
  expect(israelLocalToUtc({ date: "2026-12-15", time: "25:30" }).toISOString()).toBe(
    "2026-12-15T23:30:00.000Z",
  );
});

test("time utils computes the Israeli service date", () => {
  expect(israelDate(new Date("2026-12-15T22:30:00Z"))).toBe("2026-12-16");
});

test("time utils parses space-separated timestamps", () => {
  expect(parseTimestamp("2026-12-15 09:38:00+02:00")?.toISOString()).toBe(
    "2026-12-15T07:38:00.000Z",
  );
  expect(parseTimestamp("garbage")).toBe(undefined);
});
