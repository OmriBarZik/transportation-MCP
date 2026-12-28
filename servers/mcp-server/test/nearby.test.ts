import { expect, test } from "bun:test";
import { nearestStopPerLine } from "../src/nearby.ts";
import type { NearbyStop } from "../src/nearby.types.ts";

/** A stop with its lines, as far from the point as its code says. */
function near([code, ...lines]: string[]): NearbyStop {
  return {
    stop: {
      id: code,
      code,
      name: code,
      lat: 32,
      lon: 34.8,
      locationType: 0,
      distanceMeters: Number(code),
    },
    lineRefs: new Set(lines),
  };
}

test("nearestStopPerLine gives each line to its nearest stop, and drops stops that add none", () => {
  const stops = [
    near(["10", "a", "b"]),
    near(["20", "a", "c"]),
    near(["30", "b", "c"]),
    near(["40"]),
    near(["50", "d"]),
  ];
  expect(
    nearestStopPerLine({ stops, maxStops: 8 }).map(({ stop, lineRefs }) => [
      stop.code,
      [...lineRefs],
    ]),
  ).toEqual([
    ["10", ["a", "b"]],
    ["20", ["c"]],
    ["50", ["d"]],
  ]);
});

test("nearestStopPerLine keeps to the nearest stops when there are too many", () => {
  const stops = [near(["10", "a"]), near(["20", "b"]), near(["30", "c"])];
  expect(nearestStopPerLine({ stops, maxStops: 2 }).map(({ stop }) => stop.code)).toEqual([
    "10",
    "20",
  ]);
});
