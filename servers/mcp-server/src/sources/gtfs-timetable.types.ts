import type { ShardWriter } from "./gtfs-timetable.ts";
import type { RemoteZip } from "./zip-range.ts";

import type { Logger } from "@transit/logger";

export type GtfsTimetableProps = {
  url: string;
  maxAgeHours: number;
  /** Test-only override; production always uses the fixed GTFS_CACHE_DIR. */
  cacheDir?: string;
  logger?: Logger;
  /**
   * Writes a new index as .tmp files. Default: in this process
   * (writeTimetableIndex); the server passes one that runs it in a Worker.
   */
  buildIndex?: (props: BuildIndexProps) => Promise<void>;
};

/** What a build of the timetable index needs. */
export type BuildIndexProps = { url: string; cacheDir: string; logger: Logger };

/** One service_id of calendar.txt, with its calendar_dates.txt exceptions. Dates are YYYYMMDD. */
export type ServiceRecord = {
  id: string;
  /** Bit 0 = Sunday … bit 6 = Saturday. */
  days: number;
  start: string;
  end: string;
  added: string[];
  removed: string[];
};

/** timetable-keys.json: the strings that the binary files refer to by index. */
export type TimetableKeys = {
  stops: string[];
  routes: string[];
  services: ServiceRecord[];
};

/** timetable-meta.json. */
export type TimetableMeta = {
  version: number;
  source: string;
  /** Last-Modified of the feed the index was built from. */
  lastModified: string;
  builtAt: string;
  trips: number;
  stopCalls: number;
};

/** Stop pattern of one sample trip per route: [stopIndex, seconds, sequence, pickup, dropOff] × n. */
export type RoutePatterns = Record<string, number[]>;

/** By route index: the stops (stop indexes) that some of its trips make and its sample trip doesn't. */
export type OtherStops = Record<string, number[]>;

/** A loaded index, ready for queries. */
export type TimetableData = {
  meta: TimetableMeta;
  keys: TimetableKeys;
  stopIndex: Map<string, number>;
  routeIndex: Map<string, number>;
  /** Per trip: route index, service index. */
  trips: Uint32Array;
  patterns: RoutePatterns;
  /** Undefined for an index built before there was such a file: a new one is built. */
  otherStops: OtherStops | undefined;
  /** First and last service date of the feed (YYYY-MM-DD). */
  coverage: { from: string; to: string };
};

/** One planned call of a trip at a stop, on a service date. */
export type StopCall = {
  /** GTFS stop_id: one of the platforms when a stop_code covers several. */
  stopId: string;
  routeId: string;
  /** The trip, as its index in this build of the timetable: the same trip at two stops has the same number. */
  trip: number;
  /** Service date (YYYY-MM-DD); times after midnight still belong to it. */
  serviceDate: string;
  time: Date;
  stopSequence: number;
  /** GTFS pickup_type / drop_off_type (1 = not available). */
  pickupType: number;
  dropOffType: number;
};

/** One stop of a route's sample trip. */
export type PatternStop = {
  stopId: string;
  /** Seconds after the sample trip's first stop. */
  secondsFromStart: number;
  stopSequence: number;
  pickupType: number;
  dropOffType: number;
};

export type TimetableStatus = {
  state: "not_loaded" | "building" | "ready" | "failed";
  feedPublished?: string;
  builtAt?: string;
  coverage?: { from: string; to: string };
  trips?: number;
  stopCalls?: number;
  error?: string;
};

export type AddDaysProps = { date: string; days: number };

export type ServiceRunsOnProps = { service: ServiceRecord; date: string };

/** One data row, with the positions of the requested columns in it. */
export type CsvRow = { fields: string[]; positions: readonly number[] };

export type ForEachCsvRowProps = {
  stream: ReadableStream<Uint8Array>;
  columns: readonly string[];
  onRow: (row: CsvRow) => void;
  afterChunk?: () => Promise<void>;
};

export type InternKeyProps = { key: string; list: string[]; index: Map<string, number> };

export type AddProps = {
  stop: number;
  trip: number;
  seconds: number;
  sequence: number;
  pickup: number;
  dropOff: number;
};

export type MakeDataProps = {
  meta: TimetableMeta;
  keys: TimetableKeys;
  trips: Uint32Array;
  patterns: RoutePatterns;
  otherStops: OtherStops | undefined;
};

/** One stop call as a shard keeps it. */
export type StopRecord = {
  trip: number;
  seconds: number;
  sequence: number;
  pickup: number;
  dropOff: number;
};

export type ReadRecordProps = { bytes: Buffer; offset: number };

export type ReadStopRecordsProps = { data: TimetableData; stopId: string };

export type CallsOnServiceDatesProps = { stopId: string; serviceDates: string[] };

export type CallsBetweenProps = { stopId: string; from: Date; to: Date };

/** Trips of one route, as `StopCall` names them, each on a service date. */
export type TripCallsProps = { routeId: string; runs: { trip: number; serviceDate: string }[] };

export type RouteRunsOnProps = { routeId: string; date: string };

export type IndexStopTimesProps = {
  zip: RemoteZip;
  tripIndex: Map<string, number>;
  trips: Uint32Array;
  stops: string[];
  stopIndex: Map<string, number>;
  patterns: RoutePatterns;
  otherStops: OtherStops;
  writer: ShardWriter;
};
