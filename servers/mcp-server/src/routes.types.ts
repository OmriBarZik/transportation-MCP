import type { Stop } from "./sources/gtfs-static.types.ts";
import type { StopCall } from "./sources/gtfs-timetable.types.ts";
import type { StopVisit } from "./sources/realtime.types.ts";
import type { StrideVehicleLocation } from "./sources/stride.types.ts";
import type { ArrivalTrust } from "./trust.types.ts";

/** One run of a line between two of its stops. Its times are whole minutes since 1970, as a clock shows them. */
export type Ride = {
  on: StopCall;
  off: StopCall;
  /** By the timetable. */
  leaves: number;
  arrives: number;
};

/** What is known of a ride now: the same times, moved when its vehicle reports. */
export type RideNow = {
  leaves: number;
  arrives: number;
  trust: ArrivalTrust;
  /** How old the vehicle's report is, and how late it was there; only with `trust` live or estimated. */
  dataAgeSeconds?: number;
  delayMinutes?: number;
};

/** Looks up what is known of a ride now. */
export type RideTimes = (ride: Ride) => RideNow;

/** A ride of a way: the walk to its stop, and every run that makes it, in the timetable's order. */
export type Stage = { walkMinutes: number; rides: Ride[] };

/** One way to get there, as the assistant planned it, with the timetable's runs for each ride. */
export type WayPlan = {
  stages: Stage[];
  /** The walk from the last stop. */
  walkAfter: number;
};

/** How a change goes: in time, with under two minutes to spare, or not with the ride the timetable gives. */
export type ChangeStatus = "ok" | "tight" | "missed" | "cancelled";

/** A change to a ride from the one before it. */
export type Change = {
  status: ChangeStatus;
  walkMinutes: number;
  /** What is left after the walk, until the ride taken leaves. */
  spareMinutes: number;
  /** When the ride that is missed or cancelled was to leave. */
  instead?: number;
};

/** A ride taken on the way, what is known of it, and the change to it (none for the first). */
export type TakenRide = { ride: Ride; now: RideNow; change?: Change };

/** One departure of a way, followed to its end. */
export type WayRun = {
  /** The first ride is cancelled; a later one is missed or has little time; or all is well. */
  status: ChangeStatus;
  /** When the rider sets out, with the walk to the first stop. */
  leaves: number;
  arrives: number;
  /** When it would get there by the timetable alone. */
  plannedArrives?: number;
  walkMinutes: number;
  rides: TakenRide[];
};

export type NextRideProps = {
  rides: Ride[];
  /** The first minute it may leave. */
  from: number;
  timesOf: RideTimes;
};

export type PlannedRidesProps = { plan: WayPlan; first: Ride };

export type FollowWayProps = { plan: WayPlan; first: Ride; timesOf: RideTimes };

export type ChangeToProps = {
  stage: Stage;
  /** When the rider gets off the ride before, by the timetable and as it runs now. */
  planned: number;
  now: number;
  timesOf: RideTimes;
};

export type OvertakesProps = { run: WayRun; other: WayRun };

export type NextRunsProps = {
  plan: WayPlan;
  /** The first minute the rider can set out. */
  from: number;
  count: number;
  /** A departure to keep following, also after it left: its first ride. */
  taken?: Ride;
  timesOf: RideTimes;
};

export type RidesToWatchProps = Omit<NextRunsProps, "timesOf">;

/** Which way is ahead of every other in one thing, as its index; undefined when two are level. */
export type WaysCompared = {
  arrivesFirst?: number;
  fewestChanges?: number;
  leastWalking?: number;
};

export type AheadProps = { runs: (WayRun | undefined)[]; valueOf: (run: WayRun) => number };

/** A run with its vehicle: its planned calls, the stop of each, and the vehicle's newest position. */
export type SeenRun = {
  calls: StopCall[];
  stops: (Stop | undefined)[];
  vehicle: StrideVehicleLocation;
};

export type RideNowProps = {
  ride: Ride;
  /** The run's vehicle, when one was seen lately. */
  run?: SeenRun;
  /** What the operators' feed says of the ride at the stop it is boarded at. */
  visit?: StopVisit;
  now: Date;
};

export type VisitOfProps = { ride: Ride; visits: StopVisit[] };

export type RouteStartProps = { departAfter?: string; date?: string; now: Date };
