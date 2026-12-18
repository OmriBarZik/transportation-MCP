import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { israelDate, israelLocalToUtc, parseTimestamp, toIsraelIso } from "../src/util/time.ts";

describe("time utils", () => {
  it("handles winter (+02:00) and summer (+03:00)", () => {
    assert.equal(toIsraelIso(new Date("2026-12-15T07:38:00Z")), "2026-12-15T09:38:00+02:00");
    assert.equal(toIsraelIso(new Date("2026-07-01T07:38:00Z")), "2026-07-01T10:38:00+03:00");
  });

  it("converts local wall clock to UTC, including GTFS >24h times", () => {
    assert.equal(israelLocalToUtc("2026-12-15", "09:00").toISOString(), "2026-12-15T07:00:00.000Z");
    assert.equal(israelLocalToUtc("2026-07-01", "09:00").toISOString(), "2026-07-01T06:00:00.000Z");
    assert.equal(israelLocalToUtc("2026-12-15", "25:30").toISOString(), "2026-12-15T23:30:00.000Z");
  });

  it("computes the Israeli service date", () => {
    assert.equal(israelDate(new Date("2026-12-15T22:30:00Z")), "2026-12-16");
  });

  it("parses space-separated timestamps", () => {
    assert.equal(
      parseTimestamp("2026-12-15 09:38:00+02:00")?.toISOString(),
      "2026-12-15T07:38:00.000Z",
    );
    assert.equal(parseTimestamp("garbage"), undefined);
  });
});
