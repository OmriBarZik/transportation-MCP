import type { PlatformStore } from "./sources/platform-store.ts";
import type { Logger } from "@transit/logger";
import type { GtfsStatic } from "./sources/gtfs-static.ts";
import type { Config } from "./config.types.ts";
import type { RealtimeService } from "./realtime.ts";
import type { GtfsTimetable } from "./sources/gtfs-timetable.ts";
import type { StrideClient } from "./sources/stride.ts";
import type { ServiceAlertsClient } from "./sources/service-alerts.ts";
import type { Stop, Route } from "./sources/gtfs-static.types.ts";
import type { StopCall } from "./sources/gtfs-timetable.types.ts";
import type { StopVisit } from "./sources/realtime.types.ts";
import type { NearbyStop } from "./nearby.types.ts";
import type { StrideVehicleLocation } from "./sources/stride.types.ts";
import type { LastSeen, RunProgress, VehicleSource } from "./trip.types.ts";

export type JsonObject = Record<string, unknown>;

/** What the service needs from the real-time layer (lets tests pass a plain object). */
export type RealtimeSource = Pick<RealtimeService, "providerNames" | "getStopVisits">;

export type ServiceDependencies = {
  logger?: Logger;
  gtfs?: GtfsStatic;
  realtime?: RealtimeSource;
  stride?: StrideClient;
  timetable?: GtfsTimetable;
  /** Where the vehicles of a line were last seen: Stride's positions, kept on our server. */
  vehicles?: VehicleSource;
  /** Learned train platforms; null for none (tests). */
  platforms?: PlatformStore | null;
  alerts?: ServiceAlertsClient;
};

export type TransitServiceProps = ServiceDependencies & { config: Config };

export type LineFilter = { lineNumber?: string; lineRefs?: Set<string> };

export type TimeWindow = { date: string; from: Date; to: Date };

export type SearchStopsProps = {
  query?: string;
  city?: string;
  lat?: number;
  lon?: number;
  radius_m?: number;
  limit?: number;
};

export type GetStopProps = { stop_code: string; include_lines?: boolean; date?: string };

export type GetStopArrivalsProps = {
  stop_code: string;
  line?: string;
  line_ref?: string;
  to_stop?: string;
  max_minutes?: number;
  limit_per_line?: number;
};

export type GetNearbyDeparturesProps = {
  lat: number;
  lon: number;
  radius_m?: number;
  max_minutes?: number;
  limit?: number;
};

export type NearbyStopsProps = {
  lat: number;
  lon: number;
  radiusMeters: number;
  maxMinutes: number;
  now: Date;
};

export type ArrivalsNearProps = { near: NearbyStop; maxMinutes: number };

export type GetStopScheduleProps = {
  stop_code: string;
  line?: string;
  line_ref?: string;
  to_stop?: string;
  date?: string;
  from_time?: string;
  hours?: number;
  limit?: number;
};

export type GetStopLinesProps = { stop_code: string; date?: string };

export type SearchLinesProps = {
  line_number?: string;
  operator?: string;
  text?: string;
  mode?: string;
  limit?: number;
};

export type GetLineStopsProps = { line_ref: string; date?: string };

export type GetLineScheduleProps = {
  line_ref: string;
  date?: string;
  stop_code?: string;
  from_time?: string;
  hours?: number;
};

export type GetTripProps = {
  line_ref: string;
  stop_code?: string;
  time?: string;
  date?: string;
};

/** A line's calls at one stop: which of them is the run asked for. */
export type FindRunProps = { args: GetTripProps; stop: Stop | undefined; now: Date };

/** A run found, and the run's planned calls. */
export type RunCallsProps = { run: StopCall };

/** The line's planned departures from its first stop around a service date. */
export type RouteStartsProps = { routeId: string; stopId: string; serviceDate: string };

/** A run, its stops, and the vehicle seen on it (none when it isn't running now). */
export type RunVehicleProps = { run: StopCall; calls: StopCall[]; now: Date };

/** The vehicle on a run, or why there is none to go by. */
export type RunVehicle = { vehicle?: StrideVehicleLocation; unavailable?: boolean };

export type FormatRunProps = {
  run: StopCall;
  calls: StopCall[];
  now: Date;
  vehicle: RunVehicle;
};

export type FormatLastSeenProps = {
  seen: LastSeen | undefined;
  vehicle: StrideVehicleLocation | undefined;
  /** The run's planned calls and the stop of each, in the same order. */
  calls: StopCall[];
  stops: (Stop | undefined)[];
  now: Date;
};

export type TripNoteProps = { progress: RunProgress; unavailable: boolean; incomplete: boolean };

export type GetLineVehiclesProps = { line_ref: string; minutes_back?: number };

export type VehiclesOfLineProps = { lineRef: string; minutesBack: number; now: Date };

/** A vehicle's newest position, the run it is on and where on it (when both are known). */
export type LineVehicle = {
  position: StrideVehicleLocation;
  recordedAt: Date;
  start?: Date;
  /** The run's planned calls and the stop of each; empty when the run is not known. */
  calls: StopCall[];
  stops: (Stop | undefined)[];
  seen?: LastSeen;
};

export type FormatLineVehicleProps = { vehicle: LineVehicle; now: Date };

export type StopLineSummary = {
  lineRef: string;
  shortName: string;
  count: number;
  first: Date;
  last: Date;
  dropOffOnly: boolean;
};

export type StopSchedule = JsonObject & {
  stop: JsonObject;
  count: number;
  source: string;
  departures: JsonObject[];
};

export type ArrivalGroup = { info: JsonObject; arrivals: JsonObject[] };

export type WithCityProps = { name: string | undefined; city: string | undefined };

export type ParseLineFilterProps = { line?: string; lineRef?: string };

export type ResultKeyProps = { tool: string; args: object };

export type StopCallsProps = { stop: Stop; query: (stopId: string) => Promise<StopCall[]> };

export type NoServiceNoteProps = { date: string; span: string };

export type EnglishPlaceProps = { name?: string; city?: string };

export type FetchStopVisitsProps = {
  stopCode: string;
  maxMinutes: number;
  lineRefs?: Set<string>;
};

export type PlannedTrainTimesProps = { stop: Stop | undefined; visits: StopVisit[] };

export type FormatVisitProps = {
  visit: StopVisit;
  now: Date;
  stop?: Stop;
  plannedTime?: Date;
  /** The answer is an estimate: trust says so, and recorded_at shows each position's time. */
  estimated?: boolean;
  /** When the source answered: the data age of a visit with no report time of its own. */
  responseTime: Date;
};

export type TimeWindowProps = { date?: string; fromTime?: string; hours?: number };

export type MatchesLineProps = { call: StopCall; filter: LineFilter };

export type FormatCallProps = { call: StopCall; date: string };

export type CallPlatformProps = { call: StopCall; route: Route | undefined };

export type ComputeStopScheduleProps = {
  args: GetStopScheduleProps;
  stop: Stop;
  window: TimeWindow;
};

/** Planned calls at a stop, and the stop a rider wants to reach from it. */
export type ContinuingToProps = { calls: StopCall[]; target: Stop };

/** Live arrivals that continue to a stop, and how long the ride there is planned to take. */
export type ToStopFilter = { target: Stop; rideMinutes: Map<string, number> };

export type RequireTargetProps = { stopCode: string; toStop: string };

export type ToStopForArrivalsProps = { stop: Stop; target: Stop; maxMinutes: number };

export type ArrivesThereProps = { visit: StopVisit; toStop: ToStopFilter | undefined };

export type OpenStationNearbyProps = { stop: Stop; window: TimeWindow };

export type ComputeStopLinesProps = { stop: Stop; date: string };

export type LineStopsProps = { lineRef: string; date: string };

export type ComputeLineStopsProps = { args: GetLineStopsProps; date: string };
