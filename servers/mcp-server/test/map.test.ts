import { expect, test } from "bun:test";
import { mapData } from "../src/ui/map.ts";

test("mapData draws a line's stops and its path through them in order", () => {
  const map = mapData({
    line: { line_ref: "10933", line_number: "347", to: "תל אביב" },
    stops: [
      { seq: 1, stop_code: "39907", name: "התדהר/התעשיה", lat: 32.19621, lon: 34.88436 },
      { seq: 2, stop_code: "21472", name: "קניון עזריאלי", lat: 32.07458, lon: 34.79061 },
      { seq: 3, stop_code: "99999", name: "no coordinates" },
    ],
  });
  expect(map?.bbox).toEqual([34.79061, 32.07458, 34.88436, 32.19621]);
  expect(map?.features.map((feature) => feature.properties.kind)).toEqual(["line", "stop", "stop"]);
  expect(map?.features[0]).toEqual({
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [
        [34.88436, 32.19621],
        [34.79061, 32.07458],
      ],
    },
    properties: {
      kind: "line",
      line_ref: "10933",
      line_number: "347",
      to: "תל אביב",
      path: "stop_sequence",
    },
  });
  expect(map?.features[2]?.properties).toEqual({
    kind: "stop",
    seq: 2,
    stop_code: "21472",
    name: "קניון עזריאלי",
  });
});

test("mapData shows the stop and the live vehicles approaching it", () => {
  const map = mapData({
    stop: { stop_code: "21472", name: "Azrieli", lat: 32.07458, lon: 34.79061 },
    lines: [
      {
        line_number: "480",
        destination: "ירושלים",
        arrivals: [
          {
            minutes: 3,
            eta: "08:13",
            vehicle: "23418102",
            vehicle_location: { lat: 32.08, lon: 34.79 },
          },
          { minutes: 9, eta: "08:19" },
        ],
      },
    ],
  });
  expect(map?.features.map((feature) => feature.properties)).toEqual([
    { kind: "stop", stop_code: "21472", name: "Azrieli", focus: true },
    {
      kind: "vehicle",
      line_number: "480",
      destination: "ירושלים",
      vehicle: "23418102",
      minutes: 3,
      eta: "08:13",
    },
  ]);
});

test("mapData shows a line's recorded vehicles and skips invalid coordinates", () => {
  const map = mapData({
    line: { line_ref: "10933", line_number: "347" },
    vehicles: [
      {
        vehicle: "1",
        lat: 32.1,
        lon: 34.8,
        recorded_at: "08:10",
        age_minutes: 4,
        delay_minutes: 3,
        trip_scheduled_start: "07:40",
        trip_date: "2026-12-16",
      },
      { vehicle: "2", lat: 132.1, lon: 34.8 },
      { vehicle: "3", lat: "32.1", lon: 34.8 },
    ],
  });
  expect(map?.features).toEqual([
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [34.8, 32.1] },
      properties: {
        kind: "vehicle",
        line_ref: "10933",
        line_number: "347",
        vehicle: "1",
        recorded_at: "08:10",
        age_minutes: 4,
        delay_minutes: 3,
        trip_scheduled_start: "07:40",
        trip_date: "2026-12-16",
      },
    },
  ]);
});

test("mapData has no map for results without coordinates", () => {
  expect(mapData({ operators: [{ name: "דן" }] })).toBeUndefined();
  expect(mapData({ times: ["08:00"], line: { line_ref: "1" } })).toBeUndefined();
  expect(mapData([1, 2])).toBeUndefined();
  expect(mapData(undefined)).toBeUndefined();
});
