import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { renameSync } from "node:fs";
import { errorMessage } from "../errors.ts";
import { GTFS_CACHE_DIR } from "../paths.ts";
import { parseCsv } from "../util/csv.ts";
import { Cache } from "../util/cache.ts";
import { parseJson } from "../util/http.ts";
import { israelDate, israelLocalToUtc } from "../util/time.ts";
import {
  TIMETABLE_FILES,
  TIMETABLE_SHARD_COUNT,
  cacheFilePath,
  timetableShardName,
} from "./gtfs-cache.ts";
import { RemoteZip } from "./zip-range.ts";
import type { FileHandle } from "node:fs/promises";
import type {
  GtfsTimetableProps,
  OtherStops,
  PatternStop,
  RoutePatterns,
  ServiceRecord,
  StopCall,
  TimetableData,
  TimetableKeys,
  TimetableMeta,
  TimetableStatus,
  AddDaysProps,
  BuildIndexProps,
  ServiceRunsOnProps,
  ForEachCsvRowProps,
  IndexStopTimesProps,
  InternKeyProps,
  AddProps,
  MakeDataProps,
  ReadRecordProps,
  ReadStopRecordsProps,
  StopRecord,
  CallsOnServiceDatesProps,
  CallsBetweenProps,
  RouteRunsOnProps,
  TripCallsProps,
} from "./gtfs-timetable.types.ts";

/** Bump when the file format changes: an index of another version is rebuilt. */
const FORMAT_VERSION = 1;
/** Bytes per stop call in a shard: stop u32, trip u32, seconds u32, sequence u16, pickup u8, drop-off u8. */
const RECORD_SIZE = 16;
/** Shard files read at once for one trip's stops (each is under a megabyte). */
const SHARDS_AT_ONCE = 8;
/** Records buffered per shard before a write. */
const SHARD_BUFFER_RECORDS = 4096;
const DAY_MS = 86_400_000;
/** Weekday columns of calendar.txt, bit 0 first. */
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Thrown while the first index is still being built; the service turns it into a user message. */
export class TimetableNotReadyError extends Error {}

/** "HH:MM:SS" (hours may pass 24) to seconds; undefined when blank or malformed. */
export function gtfsSeconds(time: string): number | undefined {
  const first = time.indexOf(":");
  const second = time.indexOf(":", first + 1);
  if (first < 1 || second < 0) {
    return undefined;
  }
  const seconds =
    Number(time.slice(0, first)) * 3600 +
    Number(time.slice(first + 1, second)) * 60 +
    Number(time.slice(second + 1));
  return Number.isFinite(seconds) ? seconds : undefined;
}

/** YYYY-MM-DD to the GTFS YYYYMMDD form. */
function compactDate(date: string): string {
  return date.replaceAll("-", "");
}

/** GTFS YYYYMMDD to YYYY-MM-DD. */
function isoDate(date: string): string {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
}

/** The calendar date `days` after `date` (both YYYY-MM-DD). */
export function addDays({ date, days }: AddDaysProps): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Weekday of a YYYY-MM-DD date, 0 = Sunday. */
function weekday(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** True when the service runs on the date (YYYY-MM-DD). */
export function serviceRunsOn({ service, date }: ServiceRunsOnProps): boolean {
  const compact = compactDate(date);
  if (service.removed.includes(compact)) {
    return false;
  }
  if (service.added.includes(compact)) {
    return true;
  }
  return (
    compact >= service.start &&
    compact <= service.end &&
    (service.days & (1 << weekday(date))) !== 0
  );
}

/** One stop call, from its place in a shard (the stop itself is known to the reader). */
function readRecord({ bytes, offset }: ReadRecordProps): StopRecord {
  return {
    trip: bytes.readUInt32LE(offset + 4),
    seconds: bytes.readUInt32LE(offset + 8),
    sequence: bytes.readUInt16LE(offset + 12),
    pickup: bytes.readUInt8(offset + 14),
    dropOff: bytes.readUInt8(offset + 15),
  };
}

/**
 * Midnight of a GTFS service day as an instant. GTFS times count from "noon
 * minus 12 hours", which is midnight except on daylight-saving days.
 */
function serviceDayStart(date: string): number {
  return israelLocalToUtc({ date, time: "12:00" }).getTime() - 12 * 3_600_000;
}

/**
 * Split one CSV line. The timetable files are plain (no quotes) almost
 * everywhere, so that is the fast path; quoted fields are handled like parseCsv.
 */
export function splitCsvLine(line: string): string[] {
  if (!line.includes('"')) {
    return line.split(",");
  }
  const fields: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (inQuotes) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      inQuotes = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

/**
 * Call `onRow` for every data row of a CSV stream, with the positions of the
 * `columns` it asked for (-1 when the file has no such column), then
 * `afterChunk` once per downloaded chunk. Lines are processed chunk by chunk,
 * so a file of any size is read in constant memory.
 */
async function forEachCsvRow({
  stream,
  columns,
  onRow,
  afterChunk,
}: ForEachCsvRowProps): Promise<void> {
  const decoder = new TextDecoder();
  let rest = "";
  let positions: number[] | undefined;
  /** Parse one line: the first is the header. */
  const handle = (rawLine: string): void => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (!positions) {
      const names = splitCsvLine(line.charCodeAt(0) === 0xfeff ? line.slice(1) : line).map((name) =>
        name.trim(),
      );
      positions = columns.map((name) => names.indexOf(name));
      return;
    }
    if (line) {
      onRow({ fields: splitCsvLine(line), positions });
    }
  };
  for await (const chunk of stream) {
    const text = rest + decoder.decode(chunk, { stream: true });
    let start = 0;
    let newline = text.indexOf("\n");
    while (newline >= 0) {
      handle(text.slice(start, newline));
      start = newline + 1;
      newline = text.indexOf("\n", start);
    }
    rest = text.slice(start);
    await afterChunk?.();
  }
  rest += decoder.decode();
  if (rest) {
    handle(rest);
  }
  await afterChunk?.();
}

/** Index of `key` in a growing key list, adding it when new. */
function internKey({ key, list, index }: InternKeyProps): number {
  let position = index.get(key);
  if (position === undefined) {
    position = list.length;
    list.push(key);
    index.set(key, position);
  }
  return position;
}

/** True when `value` has the shape of timetable-meta.json. */
function isMeta(value: unknown): value is TimetableMeta {
  return (
    typeof value === "object" &&
    value !== null &&
    "version" in value &&
    "lastModified" in value &&
    "builtAt" in value &&
    typeof value.lastModified === "string" &&
    typeof value.builtAt === "string"
  );
}

/** True when `value` has the shape of timetable-keys.json. */
function isKeys(value: unknown): value is TimetableKeys {
  return (
    typeof value === "object" &&
    value !== null &&
    "stops" in value &&
    "routes" in value &&
    "services" in value &&
    Array.isArray(value.stops) &&
    Array.isArray(value.routes) &&
    Array.isArray(value.services)
  );
}

/** True when `value` is an object of number arrays (timetable-patterns.json, timetable-other-stops.json). */
function isPatterns(value: unknown): value is RoutePatterns {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.values(value).every((pattern) => Array.isArray(pattern))
  );
}

/** First and last date any service runs (YYYY-MM-DD). */
function serviceCoverage(services: ServiceRecord[]): { from: string; to: string } {
  let from = "99999999";
  let to = "00000000";
  for (const service of services) {
    for (const date of [service.start, ...service.added]) {
      from = date && date < from ? date : from;
    }
    for (const date of [service.end, ...service.added]) {
      to = date && date > to ? date : to;
    }
  }
  return { from: isoDate(from), to: isoDate(to) };
}

/**
 * Buffered writers for the shard files of one build. Records are added
 * synchronously; full buffers wait in a queue until `writeQueued`.
 */
export class ShardWriter {
  private readonly handles: FileHandle[];
  private readonly buffers: Buffer[];
  private readonly counts: number[];
  private readonly queue: { shard: number; buffer: Buffer }[] = [];

  /** Wrap already-open handles, one per shard. */
  constructor(handles: FileHandle[]) {
    this.handles = handles;
    this.buffers = handles.map(() => Buffer.alloc(SHARD_BUFFER_RECORDS * RECORD_SIZE));
    this.counts = handles.map(() => 0);
  }

  /** Create (truncate) the temporary shard files. */
  static async open(cacheDir: string): Promise<ShardWriter> {
    const handles: FileHandle[] = [];
    for (let index = 0; index < TIMETABLE_SHARD_COUNT; index++) {
      handles.push(
        await open(cacheFilePath({ cacheDir, fileName: `${timetableShardName(index)}.tmp` }), "w"),
      );
    }
    return new ShardWriter(handles);
  }

  /** Buffer one record in its stop's shard. */
  add({ stop, trip, seconds, sequence, pickup, dropOff }: AddProps): void {
    const shard = stop % TIMETABLE_SHARD_COUNT;
    const offset = this.counts[shard] * RECORD_SIZE;
    const buffer = this.buffers[shard];
    buffer.writeUInt32LE(stop, offset);
    buffer.writeUInt32LE(trip, offset + 4);
    buffer.writeUInt32LE(seconds, offset + 8);
    buffer.writeUInt16LE(Math.min(sequence, 0xffff), offset + 12);
    buffer.writeUInt8(Math.min(pickup, 0xff), offset + 14);
    buffer.writeUInt8(Math.min(dropOff, 0xff), offset + 15);
    this.counts[shard]++;
    if (this.counts[shard] === SHARD_BUFFER_RECORDS) {
      this.queue.push({ shard, buffer });
      this.buffers[shard] = Buffer.alloc(SHARD_BUFFER_RECORDS * RECORD_SIZE);
      this.counts[shard] = 0;
    }
  }

  /** Write the full buffers. */
  async writeQueued(): Promise<void> {
    for (const { shard, buffer } of this.queue.splice(0)) {
      await this.handles[shard].write(buffer);
    }
  }

  /** Write everything left and close the files. */
  async close(): Promise<void> {
    await this.writeQueued();
    for (let shard = 0; shard < TIMETABLE_SHARD_COUNT; shard++) {
      const length = this.counts[shard] * RECORD_SIZE;
      if (length) {
        await this.handles[shard].write(this.buffers[shard], 0, length);
      }
      await this.handles[shard].close();
    }
  }
}

/** calendar.txt, plus calendar_dates.txt when the feed has it. */
async function readServices(zip: RemoteZip): Promise<ServiceRecord[]> {
  const services = new Map<string, ServiceRecord>();
  const calendar = await zip.read("calendar.txt");
  const calendarText = calendar.toString("utf8");
  for (const row of parseCsv(calendarText)) {
    let days = 0;
    for (let bit = 0; bit < WEEKDAYS.length; bit++) {
      days |= row[WEEKDAYS[bit]] === "1" ? 1 << bit : 0;
    }
    services.set(row.service_id, {
      id: row.service_id,
      days,
      start: row.start_date,
      end: row.end_date,
      added: [],
      removed: [],
    });
  }
  const hasCalendarDates = await zip.has("calendar_dates.txt");
  if (hasCalendarDates) {
    const calendarDates = await zip.read("calendar_dates.txt");
    const calendarDatesText = calendarDates.toString("utf8");
    for (const row of parseCsv(calendarDatesText)) {
      let service = services.get(row.service_id);
      if (!service) {
        service = { id: row.service_id, days: 0, start: "", end: "", added: [], removed: [] };
        services.set(row.service_id, service);
      }
      const dates = row.exception_type === "2" ? service.removed : service.added;
      dates.push(row.date);
    }
  }
  return [...services.values()];
}

/**
 * Stream stop_times.txt into the shards. Rows come grouped by trip, so the
 * first trip seen of each route becomes that route's sample stop pattern. A
 * line can have trips on another way, or that end elsewhere: `otherStops`
 * gets the stops only those make.
 */
async function indexStopTimes({
  zip,
  tripIndex,
  trips,
  stops,
  stopIndex,
  patterns,
  otherStops,
  writer,
}: IndexStopTimesProps): Promise<number> {
  let count = 0;
  let currentTrip = -1;
  let collecting: number[] | undefined;
  let startSeconds = 0;
  let route = "";
  let routeStops = new Set<number>();
  const stopsByRoute = new Map<string, Set<number>>();
  const stopTimes = await zip.stream({ name: "stop_times.txt" });
  await forEachCsvRow({
    stream: stopTimes,
    columns: [
      "trip_id",
      "arrival_time",
      "departure_time",
      "stop_id",
      "stop_sequence",
      "pickup_type",
      "drop_off_type",
    ],
    onRow: ({
      fields,
      positions: [
        tripColumn,
        arrivalColumn,
        departureColumn,
        stopColumn,
        sequenceColumn,
        pickupColumn,
        dropOffColumn,
      ],
    }) => {
      const trip = tripIndex.get(fields[tripColumn] ?? "");
      const seconds =
        gtfsSeconds(fields[arrivalColumn] ?? "") ?? gtfsSeconds(fields[departureColumn] ?? "");
      const stopId = fields[stopColumn];
      if (trip === undefined || seconds === undefined || !stopId) {
        return;
      }
      const stop = internKey({ key: stopId, list: stops, index: stopIndex });
      const sequence = Number(fields[sequenceColumn]) || 0;
      const pickup = Number(fields[pickupColumn]) || 0;
      const dropOff = Number(fields[dropOffColumn]) || 0;
      if (trip !== currentTrip) {
        currentTrip = trip;
        startSeconds = seconds;
        route = String(trips[trip * 2]);
        routeStops = stopsByRoute.get(route) ?? new Set();
        stopsByRoute.set(route, routeStops);
        collecting = undefined;
        if (!patterns[route]) {
          collecting = [];
          patterns[route] = collecting;
        }
      }
      collecting?.push(stop, seconds - startSeconds, sequence, pickup, dropOff);
      if (!routeStops.has(stop)) {
        routeStops.add(stop);
        if (!collecting) {
          (otherStops[route] ??= []).push(stop);
        }
      }
      writer.add({ stop, trip, seconds, sequence, pickup, dropOff });
      count++;
    },
    afterChunk: async () => await writer.writeQueued(),
  });
  return count;
}

/**
 * Stream the timetable tables of the feed at `url` and write a complete new
 * index as .tmp files in `cacheDir`, for GtfsTimetable to swap in. For the
 * full MoT feed this holds a few hundred MB of short-lived objects, and Bun
 * keeps most of those pages after they are freed, so the server runs it in a
 * Worker (timetable-worker.ts), whose memory all goes back when it ends.
 */
export async function writeTimetableIndex({
  url,
  cacheDir,
  logger,
}: BuildIndexProps): Promise<void> {
  const zip = new RemoteZip(url);
  await zip.list();
  const lastModified = zip.lastModified ?? new Date().toISOString();
  logger.info("building timetable index", { url, feed: lastModified });
  const started = Date.now();
  await mkdir(cacheDir, { recursive: true });

  const services = await readServices(zip);
  const serviceIndex = new Map(services.map((service, index) => [service.id, index]));
  const routes: string[] = [];
  const routeIndex = new Map<string, number>();
  const tripIndex = new Map<string, number>();
  const tripValues: number[] = [];
  const tripsCsv = await zip.stream({ name: "trips.txt" });
  await forEachCsvRow({
    stream: tripsCsv,
    columns: ["route_id", "service_id", "trip_id"],
    onRow: ({ fields, positions: [routeColumn, serviceColumn, tripColumn] }) => {
      const service = serviceIndex.get(fields[serviceColumn] ?? "");
      const tripId = fields[tripColumn];
      if (service === undefined || !tripId || tripIndex.has(tripId)) {
        return;
      }
      tripIndex.set(tripId, tripIndex.size);
      const routeId = fields[routeColumn] ?? "";
      const route = internKey({ key: routeId, list: routes, index: routeIndex });
      tripValues.push(route, service);
    },
  });
  const trips = Uint32Array.from(tripValues);

  const stops: string[] = [];
  const stopIndex = new Map<string, number>();
  const patterns: RoutePatterns = {};
  const otherStops: OtherStops = {};
  const writer = await ShardWriter.open(cacheDir);
  let stopCalls: number;
  try {
    stopCalls = await indexStopTimes({
      zip,
      tripIndex,
      trips,
      stops,
      stopIndex,
      patterns,
      otherStops,
      writer,
    });
  } finally {
    await writer.close();
  }

  const meta: TimetableMeta = {
    version: FORMAT_VERSION,
    source: url,
    lastModified,
    builtAt: new Date().toISOString(),
    trips: tripIndex.size,
    stopCalls,
  };
  const keys: TimetableKeys = { stops, routes, services };
  await writeFile(
    cacheFilePath({ cacheDir, fileName: "timetable-keys.json.tmp" }),
    JSON.stringify(keys),
  );
  await writeFile(
    cacheFilePath({ cacheDir, fileName: "timetable-patterns.json.tmp" }),
    JSON.stringify(patterns),
  );
  await writeFile(
    cacheFilePath({ cacheDir, fileName: "timetable-other-stops.json.tmp" }),
    JSON.stringify(otherStops),
  );
  await writeFile(
    cacheFilePath({ cacheDir, fileName: "timetable-trips.bin.tmp" }),
    Buffer.from(trips.buffer),
  );
  // Meta last: a .tmp index with a meta file is complete.
  await writeFile(
    cacheFilePath({ cacheDir, fileName: "timetable-meta.json.tmp" }),
    JSON.stringify(meta),
  );
  logger.info("timetable index built", {
    trips: meta.trips,
    stopCalls,
    seconds: Math.round((Date.now() - started) / 1000),
  });
}

/**
 * The planned timetable of the MoT GTFS feed (calendar, trips, stop_times),
 * the same feed GtfsStatic reads its stops and routes from. It covers the
 * feed's whole validity period (about two months ahead).
 *
 * stop_times.txt is far larger than this server's memory once inflated, so it
 * is streamed once per feed and written to an on-disk index under the fixed
 * GTFS_CACHE_DIR: 256 shard files of fixed-size stop-call records, where all
 * calls at a stop are in one shard. A query reads one shard (a few MB).
 * Trips (route, service), the service calendar and one sample stop pattern
 * per route are small and kept in memory. The index is rebuilt in the
 * background when the feed changes (in a Worker on the server, see
 * writeTimetableIndex); until then the previous one is served.
 */
export class GtfsTimetable {
  private data?: TimetableData;
  private building?: Promise<void>;
  private diskChecked = false;
  private lastCheck = 0;
  private lastError?: string;
  private readonly url: string;
  private readonly maxAgeMs: number;
  private readonly cacheDir: string;
  private readonly logger: Logger;
  private readonly buildIndex: (props: BuildIndexProps) => Promise<void>;
  /**
   * The calls at a stop, as raw shard records, until the index is rebuilt
   * (cleared then). Bounded to 32 MB: two million stop calls.
   */
  private readonly stopRecords = new Cache<Buffer>({
    max: 50_000,
    maxSize: 32 * 1024 * 1024,
    sizeOf: (records) => records.byteLength,
  });

  /** Configure; nothing is read or downloaded until the first query. */
  constructor(options: GtfsTimetableProps) {
    this.url = options.url;
    this.maxAgeMs = options.maxAgeHours * 3_600_000;
    this.cacheDir = options.cacheDir ?? GTFS_CACHE_DIR;
    this.logger = options.logger ?? silentLogger();
    this.buildIndex = options.buildIndex ?? writeTimetableIndex;
  }

  /** Current state, for get_data_sources_status. */
  status(): TimetableStatus {
    const data = this.data;
    let state: TimetableStatus["state"] = "not_loaded";
    if (data) {
      state = "ready";
    } else if (this.building) {
      state = "building";
    } else if (this.lastError) {
      state = "failed";
    }
    return {
      state,
      feedPublished: data?.meta.lastModified,
      builtAt: data?.meta.builtAt,
      coverage: data?.coverage,
      trips: data?.meta.trips,
      stopCalls: data?.meta.stopCalls,
      error: this.lastError,
    };
  }

  /**
   * Make sure an index is loaded: the one on disk if any, and start a
   * background rebuild when there is none, it is older than the max age, or
   * it was built before it had every stop of a line's trips.
   * Throws TimetableNotReadyError while the first index is being built.
   */
  async ensureReady(): Promise<TimetableData> {
    if (!this.diskChecked) {
      this.diskChecked = true;
      await this.loadFromDisk();
    }
    const age = this.data?.otherStops ? Date.now() - Date.parse(this.data.meta.builtAt) : Infinity;
    if (!this.building && age >= this.maxAgeMs && Date.now() - this.lastCheck > 10 * 60_000) {
      this.lastCheck = Date.now();
      this.building = this.rebuild();
    }
    if (!this.data) {
      throw new TimetableNotReadyError(
        this.building
          ? "The planned timetable is being indexed from the MoT GTFS feed (a few minutes after the server starts for the first time). Try again in a few minutes."
          : `The planned timetable is not available: ${this.lastError ?? "unknown error"}`,
      );
    }
    return this.data;
  }

  /** Wait for a running build (tests and warm-up). */
  async waitForBuild(): Promise<void> {
    await this.building;
  }

  /** Run a build, record its error, and clear the handle. */
  private async rebuild(): Promise<void> {
    try {
      await this.buildFiles();
      this.lastError = undefined;
    } catch (error) {
      this.lastError = errorMessage(error);
      this.logger.warn("timetable build failed", { error: this.lastError });
    } finally {
      this.building = undefined;
    }
  }

  /** Load the index from the cache directory; leaves `data` unset when it is missing or invalid. */
  private async loadFromDisk(): Promise<void> {
    try {
      const data = await this.readIndex("");
      if (data) {
        this.data = data;
        this.logger.info("timetable index loaded", {
          feed: data.meta.lastModified,
          trips: data.meta.trips,
        });
      }
    } catch (error) {
      this.logger.info("no timetable index on disk yet", { error: errorMessage(error) });
    }
  }

  /**
   * The in-memory part of an index on disk (meta, keys, patterns, trips), from
   * the files named with `suffix` ("" for the live index, ".tmp" for a new
   * build); undefined when the files are invalid or of another version.
   */
  private async readIndex(suffix: "" | ".tmp"): Promise<TimetableData | undefined> {
    const path = (fileName: string): string =>
      cacheFilePath({ cacheDir: this.cacheDir, fileName: `${fileName}${suffix}` });
    const metaText = await readFile(path("timetable-meta.json"), "utf8");
    const meta = parseJson(metaText);
    if (!isMeta(meta) || meta.version !== FORMAT_VERSION) {
      return undefined;
    }
    const keysText = await readFile(path("timetable-keys.json"), "utf8");
    const keys = parseJson(keysText);
    const patternsText = await readFile(path("timetable-patterns.json"), "utf8");
    const patterns = parseJson(patternsText);
    const tripBytes = await readFile(path("timetable-trips.bin"));
    if (!isKeys(keys) || !isPatterns(patterns)) {
      return undefined;
    }
    const otherStopsFile = Bun.file(path("timetable-other-stops.json"));
    const otherStops = (await otherStopsFile.exists())
      ? parseJson(await otherStopsFile.text())
      : undefined;
    const trips = new Uint32Array(
      tripBytes.buffer.slice(tripBytes.byteOffset, tripBytes.byteOffset + tripBytes.byteLength),
    );
    return this.makeData({
      meta,
      keys,
      trips,
      patterns,
      otherStops: isPatterns(otherStops) ? otherStops : undefined,
    });
  }

  /** Lookup maps and coverage for a loaded or freshly built index. */
  private makeData({ meta, keys, trips, patterns, otherStops }: MakeDataProps): TimetableData {
    return {
      meta,
      keys,
      trips,
      patterns,
      otherStops,
      stopIndex: new Map(keys.stops.map((stop, index) => [stop, index])),
      routeIndex: new Map(keys.routes.map((route, index) => [route, index])),
      coverage: serviceCoverage(keys.services),
    };
  }

  /**
   * Write a new index for the feed, unless it has not changed since the
   * current one was built (then only its age is reset). `buildIndex` (a Worker
   * in production) writes the new index as .tmp files, which are
   * then read and swapped in.
   */
  private async buildFiles(): Promise<void> {
    const zip = new RemoteZip(this.url);
    await zip.list();
    const lastModified = zip.lastModified ?? new Date().toISOString();
    if (this.data?.otherStops && this.data.meta.lastModified === lastModified) {
      const meta = { ...this.data.meta, builtAt: new Date().toISOString() };
      await writeFile(
        cacheFilePath({ cacheDir: this.cacheDir, fileName: "timetable-meta.json" }),
        JSON.stringify(meta),
      );
      this.data = { ...this.data, meta };
      return;
    }
    const started = Date.now();
    await this.buildIndex({ url: this.url, cacheDir: this.cacheDir, logger: this.logger });
    const built = await this.readIndex(".tmp");
    if (!built) {
      throw new Error("The timetable build finished without a complete index");
    }
    // Swap the files and the in-memory index in one synchronous step, so no
    // query ever reads new shards with the old trip table (or the reverse).
    for (const file of TIMETABLE_FILES.toReversed()) {
      renameSync(
        cacheFilePath({ cacheDir: this.cacheDir, fileName: `${file}.tmp` }),
        cacheFilePath({ cacheDir: this.cacheDir, fileName: file }),
      );
    }
    this.data = built;
    this.stopRecords.clear();
    this.logger.info("timetable index swapped in", {
      feed: built.meta.lastModified,
      seconds: Math.round((Date.now() - started) / 1000),
    });
  }

  /** The raw records of the calls at a stop, from its shard. */
  private async stopBytes({ data, stopId }: ReadStopRecordsProps): Promise<Buffer> {
    const stop = data.stopIndex.get(stopId);
    if (stop === undefined) {
      return Buffer.alloc(0);
    }
    return await this.stopRecords.get({
      key: `${data.meta.builtAt}|${stop}`,
      loader: async () => {
        const shard = await readFile(
          cacheFilePath({
            cacheDir: this.cacheDir,
            fileName: timetableShardName(stop % TIMETABLE_SHARD_COUNT),
          }),
        );
        const matching: Buffer[] = [];
        for (let offset = 0; offset + RECORD_SIZE <= shard.length; offset += RECORD_SIZE) {
          if (shard.readUInt32LE(offset) === stop) {
            matching.push(shard.subarray(offset, offset + RECORD_SIZE));
          }
        }
        return Buffer.concat(matching);
      },
    });
  }

  /** The calls at a stop, whatever the day. */
  private async readStopRecords({ data, stopId }: ReadStopRecordsProps): Promise<StopRecord[]> {
    const bytes = await this.stopBytes({ data, stopId });
    const records: StopRecord[] = [];
    for (let offset = 0; offset + RECORD_SIZE <= bytes.length; offset += RECORD_SIZE) {
      records.push(readRecord({ bytes, offset }));
    }
    return records;
  }

  /**
   * Planned calls at a stop (GTFS stop_id) on the given service dates, in
   * time order. A call at 25:10 on a service date is at 01:10 the next day.
   */
  async callsOnServiceDates({
    stopId,
    serviceDates,
  }: CallsOnServiceDatesProps): Promise<StopCall[]> {
    const data = await this.ensureReady();
    const records = await this.readStopRecords({ data, stopId });
    const calls: StopCall[] = [];
    for (const serviceDate of serviceDates) {
      const running: boolean[] = [];
      for (const service of data.keys.services) {
        running.push(serviceRunsOn({ service, date: serviceDate }));
      }
      const dayStart = serviceDayStart(serviceDate);
      for (const record of records) {
        if (!running[data.trips[record.trip * 2 + 1]]) {
          continue;
        }
        calls.push({
          stopId,
          routeId: data.keys.routes[data.trips[record.trip * 2]],
          trip: record.trip,
          serviceDate,
          time: new Date(dayStart + record.seconds * 1000),
          stopSequence: record.sequence,
          pickupType: record.pickup,
          dropOffType: record.dropOff,
        });
      }
    }
    return calls.toSorted((first, second) => first.time.getTime() - second.time.getTime());
  }

  /** Planned calls at a stop between two instants (trips of the previous service day included). */
  async callsBetween({ stopId, from, to }: CallsBetweenProps): Promise<StopCall[]> {
    const dates: string[] = [];
    for (
      let date = addDays({ date: israelDate(from), days: -1 });
      date <= israelDate(to);
      date = addDays({ date, days: 1 })
    ) {
      dates.push(date);
    }
    const calls = await this.callsOnServiceDates({ stopId, serviceDates: dates });
    return calls.filter((call) => call.time >= from && call.time <= to);
  }

  /**
   * Every call of some trips of one route, in stop order, one list for each.
   * The index is kept by stop, so this reads every stop that any trip of the
   * route makes once, and picks these trips' calls.
   */
  async tripCalls({ routeId, runs }: TripCallsProps): Promise<StopCall[][]> {
    const data = await this.ensureReady();
    const pattern = await this.routePattern(routeId);
    const others = data.otherStops?.[String(data.routeIndex.get(routeId))] ?? [];
    const stopIds = [
      ...new Set([
        ...pattern.map((stop) => stop.stopId),
        ...others.map((stop) => data.keys.stops[stop]),
      ]),
    ];
    const found = runs.map((run) => ({
      ...run,
      // A trip number means nothing in another build of the index.
      known: data.keys.routes[data.trips[run.trip * 2]] === routeId,
      dayStart: serviceDayStart(run.serviceDate),
      calls: [] as StopCall[],
    }));
    /** Add the calls these trips make at one stop. */
    const collect = async (stopId: string): Promise<void> => {
      const bytes = await this.stopBytes({ data, stopId });
      for (let offset = 0; offset + RECORD_SIZE <= bytes.length; offset += RECORD_SIZE) {
        const trip = bytes.readUInt32LE(offset + 4);
        for (const run of found) {
          if (run.known && run.trip === trip) {
            const record = readRecord({ bytes, offset });
            run.calls.push({
              stopId,
              routeId,
              trip,
              serviceDate: run.serviceDate,
              time: new Date(run.dayStart + record.seconds * 1000),
              stopSequence: record.sequence,
              pickupType: record.pickup,
              dropOffType: record.dropOff,
            });
          }
        }
      }
    };
    for (let first = 0; first < stopIds.length; first += SHARDS_AT_ONCE) {
      await Promise.all(stopIds.slice(first, first + SHARDS_AT_ONCE).map(collect));
    }
    return found.map(({ calls }) =>
      calls.toSorted((first, second) => first.stopSequence - second.stopSequence),
    );
  }

  /** True when any trip of the route runs on the date. */
  async routeRunsOn({ routeId, date }: RouteRunsOnProps): Promise<boolean> {
    const data = await this.ensureReady();
    const route = data.routeIndex.get(routeId);
    if (route === undefined) {
      return false;
    }
    const running = data.keys.services.map((service) => serviceRunsOn({ service, date }));
    for (let trip = 0; trip < data.trips.length / 2; trip++) {
      if (data.trips[trip * 2] === route && running[data.trips[trip * 2 + 1]]) {
        return true;
      }
    }
    return false;
  }

  /** Stops of one sample trip of a route, in order; empty when the route has no trips. */
  async routePattern(routeId: string): Promise<PatternStop[]> {
    const data = await this.ensureReady();
    const route = data.routeIndex.get(routeId);
    const pattern = route === undefined ? undefined : data.patterns[String(route)];
    const stops: PatternStop[] = [];
    if (!pattern) {
      return stops;
    }
    for (let index = 0; index + 4 < pattern.length; index += 5) {
      stops.push({
        stopId: data.keys.stops[pattern[index]],
        secondsFromStart: pattern[index + 1],
        stopSequence: pattern[index + 2],
        pickupType: pattern[index + 3],
        dropOffType: pattern[index + 4],
      });
    }
    return stops;
  }

  /**
   * The stops that most of a route's trips make on a service date, in order.
   * Nearly every line has one way, that of its sample trip; for the others
   * the sample trip may be on a way that isn't used that day.
   */
  async usualStops({ routeId, date }: RouteRunsOnProps): Promise<PatternStop[]> {
    const data = await this.ensureReady();
    const pattern = await this.routePattern(routeId);
    if (!pattern.length || !data.otherStops?.[String(data.routeIndex.get(routeId))]) {
      return pattern;
    }
    const starts = await this.callsOnServiceDates({
      stopId: pattern[0].stopId,
      serviceDates: [date],
    });
    const runs = starts.filter((call) => call.routeId === routeId);
    const byWay = Map.groupBy(await this.tripCalls({ routeId, runs }), (calls) =>
      calls.map((call) => call.stopId).join(),
    );
    const [usual] = [...byWay.values()].toSorted((first, second) => second.length - first.length);
    if (!usual) {
      return pattern;
    }
    const [calls] = usual;
    return calls.map((call) => ({
      stopId: call.stopId,
      secondsFromStart: (call.time.getTime() - calls[0].time.getTime()) / 1000,
      stopSequence: call.stopSequence,
      pickupType: call.pickupType,
      dropOffType: call.dropOffType,
    }));
  }

  /** Every stop_id that a sample trip of any of these routes calls at. */
  async stopsServedBy(routeIds: Iterable<string>): Promise<Set<string>> {
    const data = await this.ensureReady();
    const stops = new Set<string>();
    for (const routeId of routeIds) {
      const route = data.routeIndex.get(routeId);
      const pattern = route === undefined ? undefined : data.patterns[String(route)];
      if (!pattern) {
        continue;
      }
      for (let index = 0; index + 4 < pattern.length; index += 5) {
        stops.add(data.keys.stops[pattern[index]]);
      }
    }
    return stops;
  }

  /** Feed coverage, for messages about dates outside it. */
  async coverage(): Promise<{ from: string; to: string }> {
    return (await this.ensureReady()).coverage;
  }

  /** Remove every timetable file (tests). */
  async clear(): Promise<void> {
    for (const file of TIMETABLE_FILES) {
      await rm(cacheFilePath({ cacheDir: this.cacheDir, fileName: file }), { force: true });
    }
    this.data = undefined;
    this.diskChecked = false;
  }
}
