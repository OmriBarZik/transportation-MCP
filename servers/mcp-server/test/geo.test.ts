import { expect, test } from "bun:test";
import { haversine, placeOnSegment } from "../src/util/geo.ts";
import type { SegmentCase } from "./geo.test.types.ts";

/** Two stations about 11 km apart along a meridian. */
const NORTH = { lat: 32.1, lon: 34.8 };
const SOUTH = { lat: 32.0, lon: 34.8 };

test.each<SegmentCase>([
  { name: "on the line halfway, far from both ends", point: { lat: 32.05, lon: 34.8 }, meters: 0 },
  { name: "1 km beside the middle", point: { lat: 32.05, lon: 34.8106 }, meters: 1000 },
  { name: "past an end, measured to that end", point: { lat: 32.11, lon: 34.8 }, meters: 1112 },
])("placeOnSegment measures a point $name", ({ point, meters }) => {
  expect(Math.abs(placeOnSegment({ point, from: SOUTH, to: NORTH }).meters - meters)).toBeLessThan(
    20,
  );
});

test("placeOnSegment of a segment of no length is the distance to its point", () => {
  const point = { lat: 32.01, lon: 34.8 };
  expect(
    Math.abs(
      placeOnSegment({ point, from: SOUTH, to: SOUTH }).meters -
        haversine({ from: point, to: SOUTH }),
    ),
  ).toBeLessThan(5);
});

test("placeOnSegment says how far along the segment a point is", () => {
  const { along } = placeOnSegment({ point: { lat: 32.025, lon: 34.81 }, from: SOUTH, to: NORTH });
  expect(along).toBeCloseTo(0.25, 5);
});
