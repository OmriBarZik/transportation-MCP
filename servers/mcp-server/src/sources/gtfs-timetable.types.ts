import type { Logger } from "@transit/logger";

export type GtfsTimetableOptions = {
  url: string;
  maxAgeHours: number;
  /** Test-only override; production always uses the fixed GTFS_CACHE_DIR. */
  cacheDir?: string;
  logger?: Logger;
};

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

/** A loaded index, ready for queries. */
export type TimetableData = {
  meta: TimetableMeta;
  keys: TimetableKeys;
  stopIndex: Map<string, number>;
  routeIndex: Map<string, number>;
  /** Per trip: route index, service index. */
  trips: Uint32Array;
  patterns: RoutePatterns;
  /** First and last service date of the feed (YYYY-MM-DD). */
  coverage: { from: string; to: string };
};

/** One planned call of a trip at a stop, on a service date. */
export type StopCall = {
  /** GTFS stop_id: one of the platforms when a stop_code covers several. */
  stopId: string;
  routeId: string;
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
