import type { Stop } from "./sources/gtfs-static.types.ts";
import type { StopCall } from "./sources/gtfs-timetable.types.ts";
import type { StrideArrivalsProvider } from "./sources/stride-arrivals.ts";
import type { StrideVehicleLocation } from "./sources/stride.types.ts";

/** Where a line's vehicles were last seen (a fake in tests). */
export type VehicleSource = Pick<StrideArrivalsProvider, "linePositions">;

export type PickByTimeProps = { calls: StopCall[]; wanted: Date };

export type PickAroundNowProps = {
  calls: StopCall[];
  now: Date;
  /** The planned length of the line's sample trip; 0 when the calls are not at the first stop. */
  rideMs: number;
};

export type ClosestToNowProps = { time: string; now: Date };

export type VehicleOfRunProps = {
  positions: StrideVehicleLocation[];
  /** The run's planned start. */
  start: Date;
  /** Every planned start of the line around it, this run's too. */
  starts: Date[];
  now: Date;
};

export type StartOfProps = { position: StrideVehicleLocation; starts: Date[] };

export type LastSeenProps = {
  /** The run's planned calls, in stop order. */
  calls: StopCall[];
  /** The stop of each call, in the same order. */
  stops: (Stop | undefined)[];
  /** The run's vehicle, when one was seen lately. */
  vehicle: StrideVehicleLocation | undefined;
};

export type FollowRunProps = LastSeenProps & { now: Date };

/** Where the run's vehicle was when it last reported. */
export type LastSeen = {
  recordedAt: Date;
  /** Index of the last stop it had reached, and whether it was still there. */
  index: number;
  atStop: boolean;
  /** How far it was behind its timetable there; negative when ahead. */
  delayMs: number;
};

/** One stop of a run as it stands now. */
export type RunStop = {
  /** Expected there, from the vehicle's delay; undefined without a recent position, or once passed. */
  expected?: Date;
  /** The vehicle left it, or should have by now. */
  passed: boolean;
};

/** A run as it stands now. */
export type RunProgress = {
  state: "not_started" | "running" | "finished";
  /** The times rest on a position recent enough to estimate from; without it they are the timetable's. */
  estimated: boolean;
  lastSeen?: LastSeen;
  stops: RunStop[];
};
