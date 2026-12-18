import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join, relative, isAbsolute } from "node:path";
import { errorMessage } from "../errors.ts";
import { GTFS_CACHE_DIR } from "../paths.ts";
import { parseCsv } from "../util/csv.ts";
import { haversine } from "../util/geo.ts";
import { parseJson } from "../util/http.ts";
import { normalize, tokens } from "../util/text.ts";
import { RemoteZip } from "./zip-range.ts";
import type {
  Agency,
  GtfsCacheMeta,
  GtfsFile,
  GtfsStaticOptions,
  GtfsTables,
  Route,
  RouteEndpoints,
  RouteSearchQuery,
  Stop,
  StopAddress,
  StopSearchQuery,
  StopSearchResult,
} from "./gtfs-static.types.ts";

export const GTFS_FILES: readonly GtfsFile[] = [
  "agency.txt",
  "routes.txt",
  "stops.txt",
  "translations.txt",
];

/** Every file name the cache may contain. Nothing else is ever read or written. */
const CACHE_FILE_NAMES: ReadonlySet<string> = new Set([
  ...GTFS_FILES,
  ...GTFS_FILES.map((file) => `${file}.tmp`),
  "meta.json",
]);

/** English names of operators (the MOT translations table lacks most of them). */
const OPERATOR_EN: Record<string, string> = {
  "2": "Israel Railways",
  "3": "Egged",
  "4": "Electra Afikim Transportation",
  "5": "Dan",
  "7": "Nesiot VeTayarut",
  "8": "GB Tours",
  "14": "Nativ Express",
  "15": "Metropoline",
  "16": "Superbus",
  "18": "Kavim",
  "20": "Carmelit",
  "21": "Kfir (Jerusalem Light Rail)",
  "22": "Tevel (Tel Aviv Light Rail)",
  "23": "Galim",
  "25": "Electra Afikim",
  "31": "Dan BaDarom",
  "32": "Dan Be'er Sheva",
  "33": "Cable Express",
  "34": "Tnufa",
  "35": "Beit Shemesh Express",
  "37": "Extra",
  "38": "Extra Jerusalem",
  "39": "Dan Netivim",
  "40": "United Tours",
};

export const ROUTE_TYPES: Record<string, string> = {
  "0": "light_rail",
  "1": "subway",
  "2": "rail",
  "3": "bus",
  "4": "ferry",
  "5": "cable_car",
  "6": "aerial_lift",
  "7": "funicular",
  "8": "share_taxi",
  "715": "demand_responsive",
};

/**
 * Resolve a cache file path, refusing any name outside the fixed allowlist
 * and any result that would land outside the cache directory.
 */
export function cacheFilePath(cacheDir: string, fileName: string): string {
  if (!CACHE_FILE_NAMES.has(fileName)) {
    throw new Error(`Refusing to access unexpected cache file "${fileName}"`);
  }
  const fullPath = join(cacheDir, fileName);
  const fromCacheDir = relative(cacheDir, fullPath);
  if (fromCacheDir.startsWith("..") || isAbsolute(fromCacheDir)) {
    throw new Error(`Refusing to access "${fullPath}" outside the cache directory`);
  }
  return fullPath;
}

/** Load the four GTFS tables, in order, with one loader call per file. */
async function loadTables(loader: (file: GtfsFile) => Promise<string>): Promise<GtfsTables> {
  return {
    "agency.txt": await loader("agency.txt"),
    "routes.txt": await loader("routes.txt"),
    "stops.txt": await loader("stops.txt"),
    "translations.txt": await loader("translations.txt"),
  };
}

/** True when meta.json has the fields this server wrote. */
function isCacheMeta(value: unknown): value is GtfsCacheMeta {
  return (
    typeof value === "object" &&
    value !== null &&
    "lastModified" in value &&
    typeof value.lastModified === "string"
  );
}

/** Split "<name>-<city>" on the last hyphen (stop names can contain hyphens). */
function splitNameAndCity(text: string): { name: string; city?: string } {
  const hyphen = text.lastIndexOf("-");
  if (hyphen > 0) {
    return { name: text.slice(0, hyphen).trim(), city: text.slice(hyphen + 1).trim() };
  }
  return { name: text.trim(), city: undefined };
}

/** Parse "ORIGIN-CITY<->DEST-CITY-1#" route long names used in the MOT feed. */
export function parseRouteLongName(longName: string): RouteEndpoints {
  const [left, rightRaw] = longName.split("<->");
  if (!rightRaw) {
    return {};
  }
  const right = rightRaw.replace(/-\d+[^-]*$/, "");
  const origin = splitNameAndCity(left);
  const destination = splitNameAndCity(right);
  return {
    originName: origin.name,
    originCity: origin.city,
    destinationName: destination.name,
    destinationCity: destination.city,
  };
}

/** Trimmed value, or undefined when blank. */
function blankToUndefined(value: string): string | undefined {
  return value.trim() || undefined;
}

/** Parse a MOT stop_desc such as "רחוב: בן יהודה 74 עיר: כפר סבא רציף:  קומה: ". */
function parseStopDesc(description: string): StopAddress {
  const match = description.match(/רחוב:(.*?)עיר:(.*?)רציף:(.*?)קומה:(.*)$/);
  if (!match) {
    return {};
  }
  return {
    street: blankToUndefined(match[1]),
    city: blankToUndefined(match[2]),
    platform: blankToUndefined(match[3]),
    floor: blankToUndefined(match[4]),
  };
}

/**
 * Static GTFS data from the Israeli Ministry of Transport (MOT), the same
 * nightly feed every journey planner in Israel is built on
 * (https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip).
 *
 * Only the small tables (agency, routes, stops, translations) are downloaded,
 * via HTTP Range requests, and cached on disk under the fixed GTFS_CACHE_DIR.
 * Time-dependent data (trips / stop_times) is queried from Open Bus Stride.
 */
export class GtfsStatic {
  agencies = new Map<string, Agency>();
  stops: Stop[] = [];
  stopsByCode = new Map<string, Stop>();
  stopsById = new Map<string, Stop>();
  routes = new Map<string, Route>();
  /** Hebrew text -> { EN, AR } */
  translations = new Map<string, Record<string, string>>();
  loadedAt?: Date;
  feedDate?: Date;

  private searchIndex: { stop: Stop; text: string }[] = [];
  private loading?: Promise<void>;
  private readonly url: string;
  private readonly maxAgeMs: number;
  private readonly cacheDir: string;
  private readonly logger: Logger;

  constructor(options: GtfsStaticOptions, logger: Logger = silentLogger()) {
    this.url = options.url;
    this.maxAgeMs = options.maxAgeHours * 3_600_000;
    this.cacheDir = options.cacheDir ?? GTFS_CACHE_DIR;
    this.logger = logger;
  }

  /** Ensure data is loaded (downloads on first use; refreshes in the background when stale). */
  async ensureLoaded(): Promise<void> {
    const stale =
      this.loadedAt !== undefined && Date.now() - this.loadedAt.getTime() > this.maxAgeMs;
    if (this.loadedAt && !stale) {
      return;
    }
    if (!this.loading) {
      this.loading = this.load(stale);
    }
    if (stale) {
      // Serve the stale copy while refreshing in the background.
      void this.awaitRefresh();
      return;
    }
    await this.awaitRefresh();
  }

  /** Wait for the running load, log failures of background refreshes, and clear the handle. */
  private async awaitRefresh(): Promise<void> {
    const loading = this.loading;
    const hadData = this.loadedAt !== undefined;
    try {
      await loading;
    } catch (error) {
      if (!hadData) {
        throw error;
      }
      this.logger.warn("GTFS refresh failed", { error: errorMessage(error) });
    } finally {
      if (this.loading === loading) {
        this.loading = undefined;
      }
    }
  }

  /** Fetch the tables (cache or network) and rebuild the indexes. */
  private async load(forceCheck: boolean): Promise<void> {
    const files = await this.fetchFiles(forceCheck);
    this.ingest(files);
    this.loadedAt = new Date();
  }

  /** Read all GTFS tables from the on-disk cache. */
  private async readCached(): Promise<GtfsTables> {
    return await loadTables(
      async (file) => await readFile(cacheFilePath(this.cacheDir, file), "utf8"),
    );
  }

  /** True when meta.json exists and is younger than the max age. Also restores feedDate. */
  private async isCacheFresh(forceCheck: boolean): Promise<boolean> {
    const metaPath = cacheFilePath(this.cacheDir, "meta.json");
    try {
      const metaStat = await stat(metaPath);
      const meta = parseJson(await readFile(metaPath, "utf8"));
      if (isCacheMeta(meta)) {
        this.feedDate = new Date(meta.lastModified);
      }
      return !forceCheck && Date.now() - metaStat.mtimeMs < this.maxAgeMs;
    } catch {
      return false;
    }
  }

  /** Download the GTFS tables with range requests and store them atomically in the cache. */
  private async download(): Promise<GtfsTables> {
    this.logger.info("downloading GTFS tables", { url: this.url });
    await mkdir(this.cacheDir, { recursive: true });
    const zip = new RemoteZip(this.url);
    const tables = await loadTables(async (file) => {
      const buffer = await zip.read(file);
      const tempPath = cacheFilePath(this.cacheDir, `${file}.tmp`);
      await writeFile(tempPath, buffer);
      await rename(tempPath, cacheFilePath(this.cacheDir, file));
      return buffer.toString("utf8");
    });
    const lastModified = zip.lastModified ?? new Date().toISOString();
    this.feedDate = new Date(lastModified);
    const meta: GtfsCacheMeta = {
      source: this.url,
      lastModified,
      downloadedAt: new Date().toISOString(),
    };
    await writeFile(cacheFilePath(this.cacheDir, "meta.json"), JSON.stringify(meta));
    this.logger.info("GTFS tables downloaded");
    return tables;
  }

  /** Cached tables when fresh, otherwise download; fall back to a stale cache on network errors. */
  private async fetchFiles(forceCheck: boolean): Promise<GtfsTables> {
    if (await this.isCacheFresh(forceCheck)) {
      try {
        return await this.readCached();
      } catch {
        // Cache is incomplete; download below.
      }
    }
    try {
      return await this.download();
    } catch (error) {
      this.logger.warn("GTFS download failed; trying cached copy", { error: errorMessage(error) });
      try {
        return await this.readCached();
      } catch {
        throw new Error(
          `Could not download MOT GTFS data and no cached copy exists: ${errorMessage(error)}`,
          { cause: error },
        );
      }
    }
  }

  /** Translate a Hebrew feed string (EN or AR); undefined when there is no translation. */
  translate(hebrew: string | undefined, language = "EN"): string | undefined {
    return hebrew ? this.translations.get(hebrew)?.[language] : undefined;
  }

  /** Build in-memory indexes from raw CSV text (public for tests). */
  ingest(files: GtfsTables): void {
    this.ingestTranslations(files["translations.txt"]);
    this.ingestAgencies(files["agency.txt"]);
    this.ingestRoutes(files["routes.txt"]);
    this.ingestStops(files["stops.txt"]);
  }

  /** Old-style MOT translations: trans_id (Hebrew source text), lang, translation. */
  private ingestTranslations(csv: string): void {
    this.translations.clear();
    for (const row of parseCsv(csv)) {
      const key = row.trans_id ?? row.field_value;
      const language = (row.lang ?? row.language ?? "").toUpperCase();
      if (!key || !language) {
        continue;
      }
      let byLanguage = this.translations.get(key);
      if (!byLanguage) {
        byLanguage = {};
        this.translations.set(key, byLanguage);
      }
      byLanguage[language] = row.translation;
    }
  }

  /** Index agency.txt. */
  private ingestAgencies(csv: string): void {
    this.agencies.clear();
    for (const row of parseCsv(csv)) {
      this.agencies.set(row.agency_id, {
        id: row.agency_id,
        name: row.agency_name,
        nameEn: this.translate(row.agency_name) ?? OPERATOR_EN[row.agency_id],
        url: row.agency_url,
        phone: row.agency_phone,
      });
    }
  }

  /** Index routes.txt. Trains keep their train number in route_desc. */
  private ingestRoutes(csv: string): void {
    this.routes.clear();
    for (const row of parseCsv(csv)) {
      const isRail = row.route_type === "2";
      const [makat, direction, alternative] = (row.route_desc ?? "").split("-");
      const route: Route = {
        id: row.route_id,
        agencyId: row.agency_id,
        shortName: row.route_short_name || (isRail ? row.route_desc : ""),
        longName: row.route_long_name,
        desc: row.route_desc,
        makat: isRail ? undefined : makat,
        direction: isRail ? undefined : direction,
        alternative: isRail ? undefined : alternative,
        type: row.route_type,
        mode: ROUTE_TYPES[row.route_type] ?? "other",
        ...parseRouteLongName(row.route_long_name),
      };
      this.routes.set(route.id, route);
    }
  }

  /** Index stops.txt and build the text search index. */
  private ingestStops(csv: string): void {
    this.stops = [];
    this.stopsByCode.clear();
    this.stopsById.clear();
    this.searchIndex = [];
    for (const row of parseCsv(csv)) {
      const address = parseStopDesc(row.stop_desc ?? "");
      const stop: Stop = {
        id: row.stop_id,
        code: row.stop_code,
        name: row.stop_name,
        nameEn: this.translate(row.stop_name, "EN"),
        nameAr: this.translate(row.stop_name, "AR"),
        ...address,
        cityEn: this.translate(address.city, "EN"),
        lat: Number(row.stop_lat),
        lon: Number(row.stop_lon),
        locationType: Number(row.location_type || 0),
        parentStation: row.parent_station || undefined,
        zoneId: row.zone_id || undefined,
      };
      this.stops.push(stop);
      this.stopsById.set(stop.id, stop);
      if (stop.code) {
        this.stopsByCode.set(stop.code, stop);
      }
      const searchable = [stop.name, stop.nameEn, stop.street, stop.city, stop.cityEn];
      this.searchIndex.push({ stop, text: normalize(searchable.filter(Boolean).join(" ")) });
    }
  }

  /** Stop by its public stop_code. */
  getStop(code: string): Stop | undefined {
    return this.stopsByCode.get(code.trim());
  }

  /** Route by route_id / line_ref. */
  getRoute(routeId: string | number): Route | undefined {
    return this.routes.get(String(routeId));
  }

  /** "Hebrew name (English name)" of an operator. */
  agencyName(agencyId: string | number | undefined): string | undefined {
    if (agencyId === undefined) {
      return undefined;
    }
    const agency = this.agencies.get(String(agencyId));
    if (!agency) {
      return undefined;
    }
    return agency.nameEn ? `${agency.name} (${agency.nameEn})` : agency.name;
  }

  /** Ranking score of a stop for a text query; undefined when not every word matches. */
  private textScore(
    stop: Stop,
    text: string,
    queryTokens: string[],
    fullQuery: string,
  ): number | undefined {
    const matched = queryTokens.filter((token) => text.includes(token)).length;
    if (matched < queryTokens.length) {
      return undefined;
    }
    let score = 10;
    const normalizedName = normalize(stop.name);
    if (normalizedName === fullQuery) {
      score += 20;
    } else if (normalizedName.startsWith(fullQuery)) {
      score += 10;
    } else if (normalizedName.includes(fullQuery)) {
      score += 5;
    }
    // Prefer real stops/stations over entrances etc.
    if (stop.locationType === 1) {
      score += 2;
    }
    return score;
  }

  /** Search stops by free text (Hebrew or English name / street / city) and/or proximity. */
  searchStops(query: StopSearchQuery): StopSearchResult[] {
    const limit = query.limit ?? 20;
    const queryTokens = query.query ? tokens(query.query) : [];
    const fullQuery = query.query ? normalize(query.query) : "";
    const normalizedCity = query.city ? normalize(query.city) : undefined;
    const center =
      query.lat !== undefined && query.lon !== undefined
        ? { lat: query.lat, lon: query.lon }
        : undefined;
    const radius = query.radiusMeters ?? (queryTokens.length ? 2000 : 500);

    const trimmedQuery = query.query?.trim();
    if (trimmedQuery && /^\d+$/.test(trimmedQuery)) {
      const exact = this.getStop(trimmedQuery);
      if (exact) {
        return [{ ...exact, score: 100 }];
      }
    }

    const results: StopSearchResult[] = [];
    for (const { stop, text } of this.searchIndex) {
      if (
        normalizedCity &&
        !normalize(`${stop.city ?? ""} ${stop.cityEn ?? ""}`).includes(normalizedCity)
      ) {
        continue;
      }
      let distance: number | undefined;
      if (center) {
        distance = haversine(center.lat, center.lon, stop.lat, stop.lon);
        if (distance > radius) {
          continue;
        }
      }
      let score = 0;
      if (queryTokens.length) {
        const textScore = this.textScore(stop, text, queryTokens, fullQuery);
        if (textScore === undefined) {
          continue;
        }
        score = textScore;
      }
      results.push({
        ...stop,
        distanceMeters: distance === undefined ? undefined : Math.round(distance),
        score,
      });
    }
    const sorted = results.toSorted((first, second) => {
      if (queryTokens.length && second.score !== first.score) {
        return (second.score ?? 0) - (first.score ?? 0);
      }
      if (first.distanceMeters !== undefined && second.distanceMeters !== undefined) {
        return first.distanceMeters - second.distanceMeters;
      }
      return first.name.localeCompare(second.name, "he");
    });
    return sorted.slice(0, limit);
  }

  /** True when the route's operator matches a name (HE/EN) or operator id. */
  private matchesOperator(route: Route, operator: string): boolean {
    const agency = this.agencies.get(route.agencyId);
    const names = normalize(`${agency?.name ?? ""} ${agency?.nameEn ?? ""} ${route.agencyId}`);
    return names.includes(normalize(operator)) || route.agencyId === operator;
  }

  /** Searchable origin/destination text of a route, Hebrew plus English translations. */
  private routeText(route: Route): string {
    return normalize(
      [
        route.longName,
        this.translate(route.originName),
        this.translate(route.destinationName),
        this.translate(route.originCity),
        this.translate(route.destinationCity),
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  /** Search lines (routes) by public number, operator, mode and/or free text. */
  searchRoutes(query: RouteSearchQuery): Route[] {
    const textTokens = query.text ? tokens(query.text) : [];
    const matches: Route[] = [];
    for (const route of this.routes.values()) {
      if (query.lineNumber && route.shortName !== query.lineNumber.trim()) {
        continue;
      }
      if (query.mode && route.mode !== query.mode) {
        continue;
      }
      if (query.operator && !this.matchesOperator(route, query.operator)) {
        continue;
      }
      if (textTokens.length) {
        const text = this.routeText(route);
        if (!textTokens.every((token) => text.includes(token))) {
          continue;
        }
      }
      matches.push(route);
    }
    const sorted = matches.toSorted(
      (first, second) =>
        (first.makat ?? "").localeCompare(second.makat ?? "") ||
        (first.direction ?? "").localeCompare(second.direction ?? "") ||
        (first.alternative ?? "").localeCompare(second.alternative ?? ""),
    );
    return sorted.slice(0, query.limit ?? 50);
  }
}
