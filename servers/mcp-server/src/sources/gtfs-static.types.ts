import type { Logger } from "@transit/logger";
export type GtfsFile = "agency.txt" | "routes.txt" | "stops.txt" | "translations.txt";

export type GtfsTables = Record<GtfsFile, string>;

export type Agency = {
  id: string;
  name: string;
  nameEn?: string;
  url: string;
  phone: string;
};

export type Stop = {
  id: string;
  code: string;
  name: string;
  nameEn?: string;
  nameAr?: string;
  street?: string;
  city?: string;
  cityEn?: string;
  platform?: string;
  floor?: string;
  lat: number;
  lon: number;
  locationType: number;
  parentStation?: string;
  zoneId?: string;
  /** Other names people use for the station (see station-aliases.ts). */
  aliases?: readonly string[];
};

export type StopAddress = { street?: string; city?: string; platform?: string; floor?: string };

export type RouteEndpoints = {
  originName?: string;
  originCity?: string;
  destinationName?: string;
  destinationCity?: string;
};

export type Route = RouteEndpoints & {
  /** route_id — identical to SIRI LineRef ("line_ref" in Open Bus). */
  id: string;
  agencyId: string;
  /** Public line number ("signage"). For trains this is the train number. */
  shortName: string;
  longName: string;
  /** route_desc, e.g. "10347-1-#" = <makat (official line id)>-<direction>-<alternative>. */
  desc: string;
  makat?: string;
  direction?: string;
  alternative?: string;
  type: string;
  mode: string;
};

export type StopSearchResult = Stop & {
  distanceMeters?: number;
  score?: number;
};

/** GTFS stop_ids that train lines and light-rail/subway lines call at. */
export type StationStops = {
  rail: Iterable<string>;
  lightRail: Iterable<string>;
};

export type StopSearchQuery = {
  query?: string;
  city?: string;
  lat?: number;
  lon?: number;
  radiusMeters?: number;
  limit?: number;
};

export type RouteSearchQuery = {
  lineNumber?: string;
  operator?: string;
  text?: string;
  mode?: string;
  limit?: number;
};

export type GtfsStaticOptions = {
  url: string;
  maxAgeHours: number;
  /** Test-only override; production always uses the fixed GTFS_CACHE_DIR. */
  cacheDir?: string;
  logger?: Logger;
};

export type GtfsCacheMeta = { source: string; lastModified: string; downloadedAt: string };

export type TranslateOptions = { hebrew: string | undefined; language?: string };

export type TextScoreOptions = {
  stop: Stop;
  text: string;
  queryTokens: string[];
  fullQuery: string;
};

export type MatchesCityOptions = { stop: Stop; normalizedCity: string };

export type MatchesOperatorOptions = { route: Route; operator: string };
