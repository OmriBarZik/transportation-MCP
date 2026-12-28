import { expect, test } from "bun:test";
import { placeVehicle } from "../src/vehicle-place.ts";
import type { TripPoint } from "../src/vehicle-place.types.ts";
import type { PlaceCase } from "./vehicle-place.test.types.ts";

/** A train up a meridian and a loop back to its first station: 20 minutes a leg, about 11 km each. */
const points: TripPoint[] = [
  { lat: 32.0, lon: 34.8, seconds: 0 },
  { lat: 32.1, lon: 34.8, seconds: 1200 },
  { lat: 32.2, lon: 34.8, seconds: 2400 },
  { lat: 32.1, lon: 34.8, seconds: 3600 },
  { lat: 32.0, lon: 34.8, seconds: 4800 },
];

test.each<PlaceCase>([
  {
    name: "half way between two stops, half of the leg's time on",
    lat: 32.05,
    elapsedSeconds: 700,
    place: { index: 0, atStop: false, seconds: 600 },
  },
  {
    name: "at a stop when within 100 metres of it",
    lat: 32.1005,
    elapsedSeconds: 1200,
    place: { index: 1, atStop: true, seconds: 1200 },
  },
  {
    name: "on the way back, when the timetable has it there",
    lat: 32.05,
    elapsedSeconds: 4300,
    place: { index: 3, atStop: false, seconds: 4200 },
  },
  {
    name: "at the first stop of a loop before the start, not at its last",
    lat: 32.0,
    elapsedSeconds: -300,
    place: { index: 0, atStop: true, seconds: 0 },
  },
  {
    name: "at the last stop of a loop at the end",
    lat: 32.0,
    elapsedSeconds: 4900,
    place: { index: 4, atStop: true, seconds: 4800 },
  },
])(
  "placeVehicle puts a vehicle $name",
  ({ lat, lon = 34.8, elapsedSeconds, place: { seconds, ...place } }) => {
    const placed = placeVehicle({ points, position: { lat, lon }, elapsedSeconds });
    expect(placed).toMatchObject(place);
    expect(placed?.seconds).toBeCloseTo(seconds, 0);
  },
);

test("placeVehicle skips stops whose position is unknown", () => {
  const placed = placeVehicle({
    points: [points[0], undefined, points[2]],
    position: { lat: 32.1, lon: 34.8 },
    elapsedSeconds: 1200,
  });
  expect(placed).toMatchObject({ index: 0, atStop: false });
  expect(placed?.seconds).toBeCloseTo(1200, 0);
});

test("placeVehicle finds no place for a vehicle kilometres off its route, or a trip with no known stops", () => {
  const position = { lat: 32.05, lon: 34.9 };
  expect([
    placeVehicle({ points, position, elapsedSeconds: 600 }),
    placeVehicle({ points: [undefined, undefined], position, elapsedSeconds: 600 }),
  ]).toEqual([undefined, undefined]);
});
