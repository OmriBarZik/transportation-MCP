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

export type JsonObject = Record<string, unknown>;

/** What the service needs from the real-time layer (lets tests pass a plain object). */
export type RealtimeSource = Pick<RealtimeService, "providerNames" | "getStopVisits">;

export type ServiceDependencies = {
  logger?: Logger;
  gtfs?: GtfsStatic;
  realtime?: RealtimeSource;
  stride?: StrideClient;
  timetable?: GtfsTimetable;
  /** Learned train platforms; null for none (tests). */
  platforms?: PlatformStore | null;
  alerts?: ServiceAlertsClient;
};

export type TransitServiceOptions = ServiceDependencies & { config: Config };

export type LineFilter = { lineNumber?: string; lineRefs?: Set<string> };

export type TimeWindow = { date: string; from: Date; to: Date };

export type SearchStopsArgs = {
  query?: string;
  city?: string;
  lat?: number;
  lon?: number;
  radius_m?: number;
  limit?: number;
};

export type GetStopArgs = { stop_code: string; include_lines?: boolean; date?: string };

export type GetStopArrivalsArgs = {
  stop_code: string;
  line?: string;
  line_ref?: string;
  max_minutes?: number;
  limit_per_line?: number;
};

export type GetStopScheduleArgs = {
  stop_code: string;
  line?: string;
  line_ref?: string;
  date?: string;
  from_time?: string;
  hours?: number;
  limit?: number;
};

export type GetStopLinesArgs = { stop_code: string; date?: string };

export type SearchLinesArgs = {
  line_number?: string;
  operator?: string;
  text?: string;
  mode?: string;
  limit?: number;
};

export type GetLineStopsArgs = { line_ref: string; date?: string };

export type GetLineScheduleArgs = {
  line_ref: string;
  date?: string;
  stop_code?: string;
  from_time?: string;
  hours?: number;
};

export type GetLineVehiclesArgs = { line_ref: string; minutes_back?: number };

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

export type WithCityOptions = { name: string | undefined; city: string | undefined };

export type ParseLineFilterOptions = { line?: string; lineRef?: string };

export type ResultKeyOptions = { tool: string; args: object };

export type StopCallsOptions = { stop: Stop; query: (stopId: string) => Promise<StopCall[]> };

export type NoServiceNoteOptions = { date: string; span: string };

export type EnglishPlaceOptions = { name?: string; city?: string };

export type FetchStopVisitsOptions = { stopCode: string; maxMinutes: number };

export type PlannedTrainTimesOptions = { stop: Stop | undefined; visits: StopVisit[] };

export type FormatVisitOptions = { visit: StopVisit; now: Date; stop?: Stop; plannedTime?: Date };

export type TimeWindowOptions = { date?: string; fromTime?: string; hours?: number };

export type MatchesLineOptions = { call: StopCall; filter: LineFilter };

export type FormatCallOptions = { call: StopCall; date: string };

export type CallPlatformOptions = { call: StopCall; route: Route | undefined };

export type ComputeStopScheduleOptions = {
  args: GetStopScheduleArgs;
  stop: Stop;
  window: TimeWindow;
};

export type OpenStationNearbyOptions = { stop: Stop; window: TimeWindow };

export type ComputeStopLinesOptions = { stop: Stop; date: string };

export type LineStopsOptions = { lineRef: string; date: string };

export type ComputeLineStopsOptions = { args: GetLineStopsArgs; date: string };
