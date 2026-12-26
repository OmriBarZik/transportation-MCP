import { expect, test } from "bun:test";
import { arrivalTrust, dataAgeSeconds } from "../src/trust.ts";
import type { AgeCase, TrustCase } from "./trust.test.types.ts";

const NOW = new Date("2026-12-27T06:00:00Z");
const RESPONSE = new Date("2026-12-27T05:59:40Z");
const TRACKED = { vehicleRef: "7612345", recordedAt: new Date("2026-12-27T05:59:50Z") };

test.each<TrustCase>([
  { name: "a tracked vehicle from the live feed", visit: TRACKED, estimated: false, trust: "live" },
  {
    name: "a tracked vehicle from an estimate",
    visit: TRACKED,
    estimated: true,
    trust: "estimated",
  },
  { name: "a run no vehicle has reported", visit: {}, estimated: false, trust: "planned" },
  { name: "an unreported run in an estimate", visit: {}, estimated: true, trust: "planned" },
  {
    name: "a cancelled run",
    visit: { ...TRACKED, status: "cancelled" },
    estimated: false,
    trust: "cancelled",
  },
  {
    name: "a cancelled run with no vehicle",
    visit: { status: "Cancelled" },
    estimated: true,
    trust: "cancelled",
  },
  {
    name: "a vehicle seen only by its position",
    visit: { vehicleLocation: { lat: 32.08, lon: 34.79 } },
    estimated: false,
    trust: "live",
  },
])("arrivalTrust of $name is $trust", ({ visit, estimated, trust }) => {
  expect(arrivalTrust({ visit: { stopCode: "20292", ...visit }, estimated })).toBe(trust);
});

test.each<AgeCase>([
  { name: "the vehicle's own report", recordedAt: new Date("2026-12-27T05:57:30Z"), seconds: 150 },
  { name: "the source's answer when the vehicle has none", seconds: 20 },
  {
    name: "a report a little ahead of the clock",
    recordedAt: new Date("2026-12-27T06:00:05Z"),
    seconds: 0,
  },
])("dataAgeSeconds counts from $name", ({ recordedAt, seconds }) => {
  expect(
    dataAgeSeconds({ visit: { stopCode: "20292", recordedAt }, responseTime: RESPONSE, now: NOW }),
  ).toBe(seconds);
});
