import type { GtfsStatic } from "./gtfs-static.ts";
import type { GtfsTimetable } from "./gtfs-timetable.ts";
import type { StopCall, PatternStop } from "./gtfs-timetable.types.ts";
import type { StridePositions } from "./stride-positions.ts";
import type { StrideClient } from "./stride.ts";
import type { StrideVehicleLocation } from "./stride.types.ts";

export type StrideArrivalsProps = {
  stride: Pick<StrideClient, "siriRoutes" | "recentLocations">;
  gtfs: Pick<GtfsStatic, "stopIds" | "stopsById" | "getRoute">;
  timetable: Pick<GtfsTimetable, "callsBetween" | "routePattern">;
  /** The clock (tests). */
  now?: () => Date;
  /** Where the vehicle positions come from (tests; a `StridePositions` over `stride` by default). */
  positions?: Pick<StridePositions, "recent" | "newest">;
  /** How long a line's Stride ids are used before they are looked up again (tests; 6 hours). */
  siriRouteTtlMs?: number;
  /** Longest a request waits for the ids of lines never looked up (5 seconds). */
  coldWaitMs?: number;
};

/** Stride's ids for one line ref (usually one; none when Stride has no such line). */
export type CachedSiriRoute = { ids: number[]; expires: number };

export type EstimateVisitProps = {
  stopCode: string;
  location: StrideVehicleLocation;
  calls: StopCall[];
  pattern: PatternStop[];
  now: Date;
  previewMinutes: number;
};

export type MatchCallProps = { calls: StopCall[]; pattern: PatternStop[]; start: Date };

export type MatchedCall = { call: StopCall; patternIndex: number };

export type NearestPatternStopProps = {
  pattern: PatternStop[];
  position: { lat: number; lon: number };
};

export type NearestPatternStop = {
  index: number;
  meters: number;
  /** Distance from the line: the nearest of the straight lines between its consecutive stops. */
  routeMeters: number;
};

export type PlannedVisitsProps = {
  stopCode: string;
  calls: StopCall[];
  now: Date;
  previewMinutes: number;
};

export type StrideBehindNoteProps = {
  newestPosition?: Date;
  now: Date;
  /** Stride did not answer at all (in time), rather than answering with old positions. */
  unavailable?: boolean;
};
