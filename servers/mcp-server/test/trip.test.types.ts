import type { RunProgress } from "../src/trip.types.ts";

export type ClosestCase = { now: string; time: string; wanted: string };

export type AroundNowCase = { name: string; now: string; rideMinutes: number; picked: string };

export type CallProps = { stopId: string; sequence: number; time: string };

export type PositionProps = {
  vehicle: string;
  lat?: number;
  recordedAt: string;
  start: string;
};

export type ProgressCase = {
  name: string;
  now: string;
  /** Latitude of the vehicle and when it was there; no vehicle without it. */
  seen?: { lat: number; at: string };
  state: RunProgress["state"];
  estimated: boolean;
  passed: boolean[];
  expected: (string | undefined)[];
};
