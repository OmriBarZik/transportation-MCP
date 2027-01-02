import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { silentLogger } from "@transit/logger";
import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { readConfig } from "../src/config.ts";
import { errorMessage } from "../src/errors.ts";
import { cacheFilePath } from "../src/sources/gtfs-cache.ts";
import { GtfsStatic } from "../src/sources/gtfs-static.ts";
import {
  GtfsTimetable,
  addDays,
  gtfsSeconds,
  serviceRunsOn,
  splitCsvLine,
  writeTimetableIndex,
} from "../src/sources/gtfs-timetable.ts";
import { workerBuilder } from "../src/sources/timetable-build.ts";
import { PlatformStore } from "../src/sources/platform-store.ts";
import { TransitService } from "../src/service.ts";
import { getStopSchedule } from "../src/tools/get-stop-schedule.ts";
import { showLineMap } from "../src/tools/show-line-map.ts";
import { showRoutes } from "../src/tools/show-routes.ts";
import { showStopView } from "../src/tools/show-stop-view.ts";
import { refreshRoutes } from "../src/tools/refresh-routes.ts";
import { refreshStopBoard } from "../src/tools/refresh-stop-board.ts";
import { refreshTrip } from "../src/tools/refresh-trip.ts";
import { fixtureFiles } from "./fixtures/gtfs.ts";
import { buildZip } from "./fixtures/zip.ts";
import type { RealtimeSource } from "../src/service.types.ts";
import type {
  EmptyNearbyCase,
  FindTripCase,
  NoTripCase,
  ToStopCase,
  VehicleProps,
} from "./timetable.test.types.ts";
import type { StrideVehicleLocation } from "../src/sources/stride.types.ts";
import type { StopVisit } from "../src/sources/realtime.types.ts";
import type { Server } from "bun";

type Row = Record<string, unknown>;

/** True for a JSON object row. */
function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The object rows of a JSON array (empty when it is not an array). */
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : [];
}

/** The value a promise rejects with; fails the test if it resolves. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

// Service 1 runs Sunday to Thursday, service 2 on Fridays, from 2026-12-15 to 2027-02-15.
// Trip t1: train 406 (route 30103) at Tel Aviv Merkaz (stop 37358, code 17038).
// Trips t2/t3: bus 347 (route 10933) from HaTidhar (942, code 39907) via Azrieli (13103, code 21472)
// to the central station (5000, code 28627), where t2 is drop-off only.
// Trip t4: a late train whose times pass midnight (24:30, 25:10).
// Trips t5/t6: buses from platforms 3 and 6 of the Savidor terminal (stop_code 24068, a
// parent station whose platforms share its code), about 300 m from the train station.
// Trip t7: the same line as t6 on Friday evening, going on past its last stop to Azrieli (13103).
const timetableFiles = {
  "calendar.txt": `\uFEFFservice_id,sunday,monday,tuesday,wednesday,thursday,friday,saturday,start_date,end_date
1,1,1,1,1,1,0,0,20261215,20270215
2,0,0,0,0,0,1,0,20261215,20270215
`,
  "trips.txt": `\uFEFFroute_id,service_id,trip_id,trip_headsign,direction_id,shape_id
30103,1,t1,"כרמיאל, ""מרכז""",0,1
10933,1,t2,ת"א,0,2
10933,2,t3,ת"א,0,2
30103,1,t4,כרמיאל,0,1
13428,1,t5,בת ים,0,3
10934,1,t6,רעננה,1,4
10934,2,t7,רעננה,1,5
`,
  "stop_times.txt": `\uFEFFtrip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type,shape_dist_traveled
t1,09:03:00,09:03:00,37358,1,0,1,0
t1,09:20:00,09:20:00,5000,2,1,0,9000
t2,08:00:00,08:00:00,942,1,0,1,0
t2,08:30:00,08:31:00,13103,2,0,0,12000
t2,08:50:00,08:50:00,5000,3,1,0,15000
t3,10:00:00,10:00:00,942,1,0,1,0
t3,10:40:00,10:40:00,13103,2,0,0,12000
t4,24:30:00,24:30:00,37358,1,0,1,0
t4,25:10:00,25:10:00,5000,2,1,0,9000
t5,08:10:00,08:10:00,60001,1,0,1,0
t5,08:30:00,08:30:00,13103,2,1,0,2000
t6,08:20:00,08:20:00,60002,1,0,1,0
t6,09:00:00,09:00:00,942,2,1,0,20000
t7,21:00:00,21:00:00,60002,1,0,1,0
t7,21:40:00,21:40:00,942,2,0,0,20000
t7,21:50:00,21:50:00,13103,3,1,0,25000
`,
};

const zip = buildZip({ ...fixtureFiles, ...timetableFiles });
let lastModified = "Fri, 18 Dec 2026 02:00:00 GMT";
let server: Server<undefined>;
let url: string;
const ranges: string[] = [];

/** Serve the fixture feed with HEAD and Range support, like gtfs.mot.gov.il. */
function serveZip(request: Request): Response {
  if (request.method === "HEAD") {
    return new Response(null, {
      headers: { "Content-Length": String(zip.length), "Last-Modified": lastModified },
    });
  }
  const match = /bytes=(\d+)-(\d+)/.exec(request.headers.get("range") ?? "");
  if (!match) {
    return new Response(zip);
  }
  ranges.push(match[0]);
  const start = Number(match[1]);
  const end = Math.min(Number(match[2]), zip.length - 1);
  return new Response(zip.subarray(start, end + 1), {
    status: 206,
    headers: { "Content-Range": `bytes ${start}-${end}/${zip.length}` },
  });
}

const cacheDir = mkdtempSync(join(tmpdir(), "gtfs-timetable-"));
let timetable: GtfsTimetable;
let service: TransitService;

/** Live visits the fake realtime source returns; tests that need live data set them. */
let liveVisits: StopVisit[] | undefined;

const realtime: RealtimeSource = {
  providerNames: ["test"],
  getStopVisits: async ({ stopCode }) => {
    if (!liveVisits) {
      return await Promise.reject(new Error("no live data in this test"));
    }
    return { stopCode, visits: liveVisits, responseTime: new Date(), provider: "test" };
  },
};

/** Vehicle positions the fake Stride store holds; undefined when Stride doesn't answer. */
let vehiclePositions: StrideVehicleLocation[] | undefined = [];
/** Line refs whose positions were asked for. */
const positionsAsked: string[] = [];

beforeAll(async () => {
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: serveZip });
  url = new URL("/israel-public-transportation.zip", server.url).href;
  timetable = new GtfsTimetable({ url, maxAgeHours: 24, cacheDir });
  const gtfs = new GtfsStatic({ url: "", maxAgeHours: 24 });
  gtfs.ingest(fixtureFiles);
  gtfs.loadedAt = new Date();
  const vehicles = {
    linePositions: async (lineRef: string): Promise<StrideVehicleLocation[]> => {
      positionsAsked.push(lineRef);
      return await (vehiclePositions
        ? Promise.resolve(vehiclePositions)
        : Promise.reject(new Error("Stride is slow")));
    },
  };
  service = new TransitService({ config: readConfig({}), gtfs, realtime, timetable, vehicles });
  // The first query starts the build and says the timetable is not ready yet.
  const error = await rejectionOf(service.getStopSchedule({ stop_code: "17038" }));
  expect(errorMessage(error)).toMatch(/being indexed/);
  await timetable.waitForBuild();
});

afterAll(async () => {
  await server.stop(true);
});

test("GtfsTimetable helpers parse GTFS times, dates, calendars and quoted CSV", () => {
  expect(gtfsSeconds("09:03:00")).toBe(9 * 3600 + 3 * 60);
  expect(gtfsSeconds("25:10:00")).toBe(25 * 3600 + 10 * 60);
  expect(gtfsSeconds("")).toBeUndefined();
  expect(addDays({ date: "2026-12-31", days: 1 })).toBe("2027-01-01");
  expect(splitCsvLine('30103,1,t1,"כרמיאל, ""מרכז""",0')).toEqual([
    "30103",
    "1",
    "t1",
    'כרמיאל, "מרכז"',
    "0",
  ]);
  const weekdays = {
    id: "1",
    days: 0b0011111,
    start: "20261215",
    end: "20270215",
    added: [],
    removed: [],
  };
  expect(serviceRunsOn({ service: weekdays, date: "2026-12-20" })).toBe(true); // Sunday
  expect(serviceRunsOn({ service: weekdays, date: "2026-12-25" })).toBe(false); // Friday
  expect(serviceRunsOn({ service: weekdays, date: "2027-03-01" })).toBe(false); // after end_date
  expect(
    serviceRunsOn({ service: { ...weekdays, removed: ["20261220"] }, date: "2026-12-20" }),
  ).toBe(false);
  expect(serviceRunsOn({ service: { ...weekdays, added: ["20261226"] }, date: "2026-12-26" })).toBe(
    true,
  );
});

test("GtfsTimetable streams the feed with range requests and indexes it on disk", async () => {
  expect(ranges.length > 0).toBeTruthy();
  const status = timetable.status();
  expect(status.state).toBe("ready");
  expect(status.trips).toBe(7);
  expect(status.stopCalls).toBe(16);
  expect(status.coverage).toEqual({ from: "2026-12-15", to: "2027-02-15" });
  expect(
    await Bun.file(cacheFilePath({ cacheDir, fileName: "timetable-meta.json" })).exists(),
  ).toBe(true);
  expect(() => cacheFilePath({ cacheDir, fileName: "timetable-shard-256.bin" })).toThrow(
    /unexpected cache file/,
  );
});

test("TransitService get_stop_schedule returns planned departures for a future date, with train numbers", async () => {
  // A Sunday after the feed was published (Stride has no timetable for days that haven't happened).
  const schedule = await service.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-20",
    from_time: "09:00",
    hours: 1,
  });
  expect(schedule.count).toBe(1);
  expect(schedule.source).toBe("MOT GTFS planned timetable");
  const [departure] = rows(schedule.departures);
  expect(departure.time).toBe("09:03");
  expect(departure.next_day).toBeUndefined();
  expect(departure.line_number).toBe("406");
  expect(departure.line_ref).toBe("30103");
  expect(departure.mode).toBe("rail");
  expect(JSON.stringify(schedule)).not.toContain("NaN");
});

test("TransitService get_stop_schedule follows the calendar, line filters and drop-off-only calls", async () => {
  const friday = await service.getStopSchedule({
    stop_code: "39907",
    date: "2026-12-25",
    from_time: "06:00",
    hours: 12,
  });
  expect(rows(friday.departures).map((departure) => departure.time)).toEqual(["10:00"]);
  const sunday = await service.getStopSchedule({
    stop_code: "28627",
    date: "2026-12-20",
    from_time: "08:00",
    hours: 2,
  });
  expect(rows(sunday.departures).map((departure) => departure.line_number)).toEqual(["347", "406"]);
  expect(rows(sunday.departures).every((departure) => departure.drop_off_only === true)).toBe(true);
  expect(String(sunday.note)).toMatch(/2 entries are drop_off_only/);
  const onlyTrain = await service.getStopSchedule({
    stop_code: "28627",
    date: "2026-12-20",
    from_time: "08:00",
    hours: 2,
    line: "406",
  });
  expect(rows(onlyTrain.departures).map((departure) => departure.line_ref)).toEqual(["30103"]);
});

test("GtfsTimetable puts trips after midnight on the previous service day", async () => {
  const night = await service.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-21",
    from_time: "00:00",
    hours: 1,
  });
  const [departure] = rows(night.departures);
  expect(departure.time).toBe("00:30");
  expect(departure.next_day).toBeUndefined();
  // Saturday night: service 1 does not run on Saturday, so nothing after midnight on Sunday.
  const saturdayNight = await service.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-20",
    from_time: "00:00",
    hours: 1,
  });
  expect(saturdayNight.count).toBe(0);
});

test("TransitService explains dates outside the feed instead of an empty list", async () => {
  const schedule = await service.getStopSchedule({ stop_code: "17038", date: "2027-03-01" });
  expect(schedule.count).toBe(0);
  expect(String(schedule.note)).toMatch(/covers 2026-12-15 to 2027-02-15/);
});

test("TransitService get_stop_lines summarizes a future service day", async () => {
  const result = await service.getStopLines({ stop_code: "28627", date: "2026-12-20" });
  const lines = rows(result.lines);
  expect(lines.map((line) => line.line_number)).toEqual(["347", "406"]);
  const train = lines.find((line) => line.line_ref === "30103");
  expect(train?.trips_today).toBe(2);
  expect(train?.first).toBe("09:20");
  expect(train?.last).toBe("01:10");
  expect(train?.drop_off_only).toBe(true);
});

test("TransitService get_line_stops and get_line_schedule use the timetable", async () => {
  const stops = await service.getLineStops({ line_ref: "10933", date: "2026-12-20" });
  expect(rows(stops.stops).map((stop) => [stop.stop_code, stop.minutes_from_start])).toEqual([
    ["39907", 0],
    ["21472", 30],
    ["28627", 50],
  ]);
  const friday = await service.getLineSchedule({ line_ref: "10933", date: "2026-12-25" });
  expect(friday.at_origin).toBe(true);
  expect(friday.times).toEqual(["10:00"]);
  const error = await rejectionOf(service.getLineStops({ line_ref: "10933", date: "2026-12-26" }));
  expect(errorMessage(error)).toMatch(/no service on 2026-12-26/);
});

test("GtfsTimetable lists every call of one trip in stop order, also after midnight", async () => {
  const late = (
    await timetable.callsOnServiceDates({ stopId: "37358", serviceDates: ["2026-12-20"] })
  ).at(-1);
  if (!late) {
    throw new Error("the fixture has a late train");
  }
  const [calls = []] = await timetable.tripCalls({ routeId: "30103", runs: [late] });
  expect(calls.map((call) => [call.stopId, call.time.toISOString()])).toEqual([
    ["37358", "2026-12-20T22:30:00.000Z"],
    ["5000", "2026-12-20T23:10:00.000Z"],
  ]);
  // The trip's number belongs to its own route.
  expect(await timetable.tripCalls({ routeId: "10933", runs: [late] })).toEqual([[]]);
});

test("GtfsTimetable lists the stops of a trip that its line's other trips don't make", async () => {
  const [evening] = await timetable.callsOnServiceDates({
    stopId: "60002",
    serviceDates: ["2026-12-25"],
  });
  const [calls = []] = await timetable.tripCalls({ routeId: "10934", runs: [evening] });
  expect(calls.map((call) => call.stopId)).toEqual(["60002", "942", "13103"]);
});

// Line 10934 ends at HaTidhar (39907) on weekdays, and goes on to Azrieli (21472) on Fridays.
test.each([
  ["2026-12-20", ["24068", "39907"]],
  ["2026-12-25", ["24068", "39907", "21472"]],
])("TransitService get_line_stops gives the way a line's trips take on %s", async (date, stops) => {
  const result = await service.getLineStops({ line_ref: "10934", date });
  expect(rows(result.stops).map((stop) => stop.stop_code)).toEqual(stops);
});

test("GtfsTimetable serves an index without the other trips' stops while it builds a new one", async () => {
  const olderDir = mkdtempSync(join(tmpdir(), "gtfs-timetable-older-"));
  const first = new GtfsTimetable({ url, maxAgeHours: 24, cacheDir: olderDir });
  await rejectionOf(first.ensureReady());
  await first.waitForBuild();
  await rm(cacheFilePath({ cacheDir: olderDir, fileName: "timetable-other-stops.json" }));
  const next = new GtfsTimetable({ url, maxAgeHours: 24, cacheDir: olderDir });
  // The older index answers at once; the same feed is indexed again for the missing file.
  expect((await next.ensureReady()).otherStops).toBeUndefined();
  await next.waitForBuild();
  expect((await next.ensureReady()).otherStops).toEqual({ "3": [expect.any(Number)] });
});

test("GtfsTimetable reloads its index from disk and rebuilds only when the feed changes", async () => {
  const fromDisk = new GtfsTimetable({ url, maxAgeHours: 24, cacheDir });
  await fromDisk.ensureReady();
  const calls = await fromDisk.callsOnServiceDates({
    stopId: "37358",
    serviceDates: ["2026-12-20"],
  });
  expect(calls.map((call) => call.time.toISOString())).toEqual([
    "2026-12-20T07:03:00.000Z",
    "2026-12-20T22:30:00.000Z",
  ]);
  const before = ranges.length;
  const stale = new GtfsTimetable({ url, maxAgeHours: 0, cacheDir });
  await stale.ensureReady();
  await stale.waitForBuild();
  // Only HEAD and the central directory were fetched: the feed had not changed.
  expect(ranges.length - before).toBeLessThanOrEqual(2);
  lastModified = "Sat, 19 Dec 2026 02:00:00 GMT";
  const changed = new GtfsTimetable({ url, maxAgeHours: 0, cacheDir });
  await changed.ensureReady();
  await changed.waitForBuild();
  expect(changed.status().feedPublished).toBe("2026-12-19T02:00:00.000Z");
});

test("GtfsTimetable swaps in what its builder writes, and keeps the old index when a build fails", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gtfs-timetable-builder-"));
  const first = new GtfsTimetable({ url, maxAgeHours: 24, cacheDir: dir });
  await rejectionOf(first.ensureReady());
  await first.waitForBuild();
  const feedBefore = first.status().feedPublished;
  const previous = lastModified;
  lastModified = "Sun, 20 Dec 2026 02:00:00 GMT";
  try {
    const failing = new GtfsTimetable({
      url,
      maxAgeHours: 0,
      cacheDir: dir,
      buildIndex: async () => await Promise.reject(new Error("build process exited with 1")),
    });
    await failing.ensureReady();
    await failing.waitForBuild();
    expect(failing.status()).toMatchObject({
      state: "ready",
      feedPublished: feedBefore,
      error: "build process exited with 1",
    });
    const calls = await failing.callsOnServiceDates({
      stopId: "37358",
      serviceDates: ["2026-12-20"],
    });
    expect(calls).toHaveLength(2);

    // A builder that writes nothing leaves no complete index to swap in.
    const empty = new GtfsTimetable({
      url,
      maxAgeHours: 0,
      cacheDir: dir,
      buildIndex: async () => {},
    });
    await empty.ensureReady();
    await empty.waitForBuild();
    expect(empty.status().feedPublished).toBe(feedBefore);
    expect(empty.status().error).toBeDefined();

    const builds: string[] = [];
    const working = new GtfsTimetable({
      url,
      maxAgeHours: 0,
      cacheDir: dir,
      buildIndex: async (props) => {
        builds.push(props.cacheDir);
        await writeTimetableIndex(props);
      },
    });
    await working.ensureReady();
    await working.waitForBuild();
    expect(builds).toEqual([dir]);
    expect(working.status()).toMatchObject({
      state: "ready",
      feedPublished: "2026-12-20T02:00:00.000Z",
      error: undefined,
    });
    expect(
      await Bun.file(
        cacheFilePath({ cacheDir: dir, fileName: "timetable-meta.json.tmp" }),
      ).exists(),
    ).toBe(false);
  } finally {
    lastModified = previous;
  }
});

test("workerBuilder builds the index in a Worker, and reports a failed build", async () => {
  const dir = mkdtempSync(join(tmpdir(), "gtfs-timetable-worker-"));
  const build = workerBuilder({ logLevel: "error", logFormat: "json" });
  const fromWorker = new GtfsTimetable({ url, maxAgeHours: 24, cacheDir: dir, buildIndex: build });
  await rejectionOf(fromWorker.ensureReady());
  await fromWorker.waitForBuild();
  expect(fromWorker.status()).toMatchObject({ state: "ready", trips: 7, stopCalls: 16 });
  // Nothing listens on port 1: the Worker's download fails and the build rejects with its error.
  const unreachable = "http://127.0.0.1:1/israel-public-transportation.zip";
  expect(
    errorMessage(
      await rejectionOf(build({ url: unreachable, cacheDir: dir, logger: silentLogger() })),
    ),
  ).toMatch(/127\.0\.0\.1:1/);
});

test("TransitService caches feed-only results until the feed changes", async () => {
  const first = await service.getStopLines({ stop_code: "28627", date: "2026-12-20" });
  expect(await service.getStopLines({ stop_code: "28627", date: "2026-12-20" })).toBe(first);
  const schedule = await service.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-20",
    from_time: "09:00",
  });
  expect(
    await service.getStopSchedule({ stop_code: "17038", date: "2026-12-20", from_time: "09:00" }),
  ).toBe(schedule);
  const search = await service.searchStops({ query: "עזריאלי" });
  expect(await service.searchStops({ query: "עזריאלי" })).toBe(search);
});

test("GtfsStatic keeps every platform behind a stop_code and shows the code once", () => {
  const gtfs = new GtfsStatic({ url: "", maxAgeHours: 24 });
  gtfs.ingest(fixtureFiles);
  const terminal = gtfs.getStop("24068");
  expect(terminal?.id).toBe("60000");
  expect(gtfs.stopIds("24068")).toEqual(["60000", "60001", "60002"]);
  expect(gtfs.platforms("24068")).toEqual(["3", "6"]);
  expect(gtfs.platforms("21472")).toEqual([]);
  const codes = gtfs.searchStops({ query: "סבידור" }).map((stop) => stop.code);
  expect(codes.filter((code) => code === "24068")).toHaveLength(1);
  // Without the timetable nothing is known to be a train station.
  expect(terminal ? gtfs.isStation(terminal) : undefined).toBe(false);
});

test("TransitService get_stop_schedule covers every platform behind a stop_code", async () => {
  const schedule = await service.getStopSchedule({
    stop_code: "24068",
    date: "2026-12-20",
    from_time: "08:00",
    hours: 2,
  });
  const departures = rows(schedule.departures);
  expect(departures.map((departure) => [departure.time, departure.line_number])).toEqual([
    ["08:10", "1"],
    ["08:20", "347"],
  ]);
  expect(departures.map((departure) => departure.platform)).toEqual(["3", "6"]);
  const lines = await service.getStopLines({ stop_code: "24068", date: "2026-12-20" });
  expect(rows(lines.lines).map((line) => line.line_ref)).toEqual(["13428", "10934"]);
});

test("TransitService search_stops puts the train station first for the name people use", async () => {
  const english = rows((await service.searchStops({ query: "Savidor" })).stops);
  expect(english.map((stop) => stop.stop_code)).toEqual(["17038", "24068"]);
  expect(english[0].is_station).toBe(true);
  // The bus terminal is not a station, and its platforms are one result.
  expect(english[1].is_station).toBeUndefined();
  expect(english[1].platforms).toEqual(["3", "6"]);
  const hebrew = rows((await service.searchStops({ query: "תל אביב סבידור" })).stops);
  expect(hebrew[0].stop_code).toBe("17038");
  // Train stations have no city in the feed: a city filter matches their name instead.
  const inCity = rows(
    (await service.searchStops({ query: "תל אביב מרכז", city: "תל אביב" })).stops,
  );
  expect(inCity[0].stop_code).toBe("17038");
});

test("TransitService get_stop_arrivals adds a train's planned time and delay, and keeps cancelled runs", async () => {
  // Wednesday 16 Dec 2026, 08:55: train 406 (trip t1) is planned at Tel Aviv Merkaz at 09:03.
  setSystemTime(new Date("2026-12-16T08:55:00+02:00"));
  liveVisits = [
    {
      stopCode: "17038",
      lineNumber: "406",
      lineRef: "30103",
      operatorRef: "2",
      expectedArrival: new Date("2026-12-16T09:10:00+02:00"),
      platform: "3",
      status: "delayed",
    },
    {
      stopCode: "17038",
      lineNumber: "999",
      lineRef: "99999",
      aimedArrival: new Date("2026-12-16T09:20:00+02:00"),
      status: "cancelled",
    },
  ];
  try {
    const result = await service.getStopArrivals({ stop_code: "17038" });
    const arrivals = rows(result.lines).flatMap((line) => rows(line.arrivals));
    expect(arrivals).toHaveLength(2);
    expect(arrivals[0]).toMatchObject({
      eta: "09:10",
      planned: "09:03",
      delay_minutes: 7,
      platform: "3",
      status: "delayed",
    });
    expect(arrivals[0]?.cancelled).toBeUndefined();
    expect(arrivals[1]).toMatchObject({ eta: "09:20", planned: "09:20", cancelled: true });
    expect(arrivals[1]?.delay_minutes).toBeUndefined();
  } finally {
    liveVisits = undefined;
    setSystemTime();
  }
});

test("TransitService explains an empty schedule on Shabbat", async () => {
  // Saturday: neither service 1 (Sunday-Thursday) nor service 2 (Friday) runs.
  const schedule = await service.getStopSchedule({ stop_code: "17038", date: "2026-12-19" });
  expect(schedule.count).toBe(0);
  expect(String(schedule.note)).toMatch(/Saturday.*Shabbat/);
  const lines = await service.getStopLines({ stop_code: "17038", date: "2026-12-19" });
  expect(String(lines.note)).toMatch(/on this date.*Shabbat/);
});

test("TransitService get_stop_schedule suggests the open station when a station is closed at night", async () => {
  // HaShalom (17046) has no trains; train 406 (trip t4, 24:30 on 15 Dec) stops at Savidor at 00:30.
  const night = await service.getStopSchedule({
    stop_code: "17046",
    date: "2026-12-16",
    from_time: "00:00",
    hours: 1,
  });
  expect(night.count).toBe(0);
  expect(night.alternative).toMatchObject({
    stop_code: "17038",
    name: "תל אביב מרכז",
    count: 1,
    departures: [{ time: "00:30", line_number: "406" }],
  });
  expect(String(night.note)).toMatch(/closed then.*17038/);
  // No trains at Savidor either (11:00-12:00): nothing to suggest.
  const midday = await service.getStopSchedule({
    stop_code: "17046",
    date: "2026-12-16",
    from_time: "11:00",
    hours: 1,
  });
  expect(midday.alternative).toBeUndefined();
  // A station that is not on the list gets no suggestion.
  const savidor = await service.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-16",
    from_time: "11:00",
    hours: 1,
  });
  expect(savidor.alternative).toBeUndefined();
});

test("TransitService shows a train's platform learned from live data on its planned calls", async () => {
  const platforms = PlatformStore.open({ path: ":memory:", create: true });
  const gtfs = new GtfsStatic({ url: "", maxAgeHours: 24 });
  gtfs.ingest(fixtureFiles);
  gtfs.loadedAt = new Date();
  const learning = new TransitService({
    config: readConfig({}),
    gtfs,
    realtime,
    timetable,
    platforms,
  });
  const before = await learning.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-16",
    from_time: "09:00",
    hours: 1,
  });
  expect(rows(before.departures)[0]?.platform).toBeUndefined();
  setSystemTime(new Date("2026-12-16T08:55:00+02:00"));
  liveVisits = [
    {
      stopCode: "17038",
      lineNumber: "406",
      lineRef: "30103",
      expectedArrival: new Date("2026-12-16T09:05:00+02:00"),
      platform: "3",
    },
  ];
  try {
    await learning.getStopArrivals({ stop_code: "17038" });
  } finally {
    liveVisits = undefined;
    setSystemTime();
  }
  expect(platforms?.lookup({ train: "406", stopCode: "17038" })).toBe("3");
  // Any day's train 406 at Tel Aviv Merkaz now shows it, even though the result was cached before.
  const after = await learning.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-16",
    from_time: "09:00",
    hours: 1,
  });
  expect(rows(after.departures)[0]).toMatchObject({
    line_number: "406",
    platform: "3",
    platform_source: "live_history",
  });
});

test("refresh_stop_board returns the same board as show_stop_view", async () => {
  const args = { stop_code: "17038", date: "2026-12-20", from_time: "09:00", language: "en" };
  const shown = await showStopView.call({ service, args });
  const refreshed = await refreshStopBoard.call({ service, args });
  expect(refreshed.isError).toBeUndefined();
  expect(refreshed.structuredContent).toEqual(shown.structuredContent);
  expect(refreshed.structuredContent).toMatchObject({ view_language: "en" });
});

test("show_stop_view and show_line_map return the view's data; data tools return text only", async () => {
  const board = await showStopView.call({
    service,
    args: {
      stop_code: "17038",
      planned: true,
      date: "2026-12-20",
      from_time: "09:00",
    },
  });
  expect(board.isError).toBeUndefined();
  expect(board.structuredContent).toMatchObject({ stop: { stop_code: "17038" } });
  expect(Array.isArray(board.structuredContent?.departures)).toBe(true);
  const lineMap = await showLineMap.call({
    service,
    args: { line_ref: "10933", date: "2026-12-20" },
  });
  expect(lineMap.structuredContent?.map).toMatchObject({ type: "FeatureCollection" });
  const plain = await getStopSchedule.call({
    service,
    args: {
      stop_code: "17038",
      date: "2026-12-20",
      from_time: "09:00",
    },
  });
  expect(plain.structuredContent).toBeUndefined();
});

test("get_stop_schedule names its line filter, so the board can draw the same table again", async () => {
  const filtered = await service.getStopSchedule({
    stop_code: "17038",
    line: "406",
    date: "2026-12-20",
    from_time: "09:00",
  });
  const all = await service.getStopSchedule({
    stop_code: "17038",
    date: "2026-12-20",
    from_time: "09:00",
  });
  expect([filtered.filter, all.filter]).toEqual([{ line: "406" }, undefined]);
});

test.each<ToStopCase>([
  { from: "21472", to: "28627", times: [["08:30", "08:50", 20]] },
  { from: "39907", to: "21472", times: [["08:00", "08:30", 30]] },
  { from: "39907", to: "28627", times: [["08:00", "08:50", 50]] },
  { from: "28627", to: "21472", times: [] },
  { from: "17038", to: "21472", times: [] },
])(
  "get_stop_schedule from $from to_stop $to lists only trips that go on there",
  async ({ from, to, times }) => {
    const result = await service.getStopSchedule({
      stop_code: from,
      to_stop: to,
      date: "2026-12-20",
      from_time: "07:00",
      hours: 4,
    });
    expect(
      rows(result.departures).map((departure) => [
        departure.time,
        departure.arrives_at_to_stop,
        departure.ride_minutes,
      ]),
    ).toEqual(times);
    expect(result).toMatchObject({ to_stop: { stop_code: to }, filter: { to_stop: to } });
  },
);

test("get_stop_arrivals with to_stop keeps the lines that go on there and adds the planned ride", async () => {
  // Wednesday 16 Dec 2026, 08:20: bus 347 (trip t2) is planned at Azrieli at 08:30 and at the central station at 08:50.
  setSystemTime(new Date("2026-12-16T08:20:00+02:00"));
  liveVisits = [
    {
      stopCode: "21472",
      lineNumber: "347",
      lineRef: "10933",
      vehicleRef: "1",
      expectedArrival: new Date("2026-12-16T08:35:00+02:00"),
    },
    {
      stopCode: "21472",
      lineNumber: "406",
      lineRef: "30103",
      vehicleRef: "2",
      expectedArrival: new Date("2026-12-16T08:40:00+02:00"),
    },
  ];
  try {
    const result = await service.getStopArrivals({ stop_code: "21472", to_stop: "28627" });
    expect(
      rows(result.lines).map((line) => [
        line.line_number,
        line.ride_minutes,
        rows(line.arrivals).map((arrival) => arrival.arrives_at_to_stop),
      ]),
    ).toEqual([["347", 20, ["08:55"]]]);
    expect(result).toMatchObject({ to_stop: { stop_code: "28627" } });
    expect(String(result.note)).toContain("not a route plan");
  } finally {
    liveVisits = undefined;
    setSystemTime();
  }
});

test("get_stop_schedule refuses a to_stop that is the stop itself", async () => {
  const error = await rejectionOf(
    service.getStopSchedule({ stop_code: "21472", to_stop: "21472" }),
  );
  expect(errorMessage(error)).toMatch(/different stop/);
});

/** A recorded position of a bus on line 347 (route 10933). */
function vehicleAt({ lat, lon, recordedAt, start }: VehicleProps): StrideVehicleLocation {
  return {
    id: 1,
    recorded_at_time: recordedAt,
    lat,
    lon,
    bearing: 200,
    velocity: 40,
    distance_from_journey_start: null,
    siri_route__line_ref: 10933,
    siri_route__operator_ref: 15,
    siri_ride__journey_ref: "2026-12-16-1",
    siri_ride__scheduled_start_time: start,
    siri_ride__vehicle_ref: "7654321",
  };
}

test.each<FindTripCase>([
  {
    name: "by its departure from the first stop",
    args: { line_ref: "10933", time: "08:00", date: "2026-12-20" },
    date: "2026-12-20",
    departs: "08:00",
    arrives: "08:50",
  },
  {
    name: "by its time at a stop on the way, a few minutes off",
    args: { line_ref: "10933", stop_code: "21472", time: "08:36", date: "2026-12-20" },
    date: "2026-12-20",
    departs: "08:00",
    arrives: "08:50",
  },
  {
    name: "after midnight, on the calendar date",
    args: { line_ref: "30103", stop_code: "28627", time: "01:10", date: "2026-12-21" },
    date: "2026-12-21",
    departs: "00:30",
    arrives: "01:10",
  },
  {
    name: "by the date alone when it is the only one",
    args: { line_ref: "10933", date: "2026-12-25" },
    date: "2026-12-25",
    departs: "10:00",
    arrives: "10:40",
  },
])("get_trip finds a run $name", async ({ args, date, departs, arrives }) => {
  expect(await service.getTrip(args)).toMatchObject({
    date,
    departs,
    arrives,
    trust: "planned",
    line: { line_ref: args.line_ref },
  });
});

test.each<NoTripCase>([
  {
    name: "names the day's times when none is near the time asked for",
    args: { line_ref: "10933", time: "15:00", date: "2026-12-20" },
    message: /around 15:00 from its first stop on 2026-12-20\. Planned times: 08:00\./,
  },
  {
    name: "asks for a time when the line runs more than once that day",
    args: { line_ref: "30103", date: "2026-12-21" },
    message: /has 2 runs: pass time.*00:30, 09:03/,
  },
  {
    name: "says when the line doesn't run on the date",
    args: { line_ref: "10933", date: "2026-12-26" },
    message: /no planned run from its first stop on 2026-12-26/,
  },
  {
    name: "says when the line doesn't serve the stop",
    args: { line_ref: "10933", stop_code: "17038", time: "08:00", date: "2026-12-20" },
    message: /no planned run at stop 17038/,
  },
  {
    name: "says when the date is outside the feed",
    args: { line_ref: "10933", date: "2027-03-01" },
    message: /covers 2026-12-15 to 2027-02-15/,
  },
  {
    name: "says when the line is unknown",
    args: { line_ref: "1", time: "08:00" },
    message: /line_ref 1 has no trips/,
  },
])("get_trip $name", async ({ args, message }) => {
  expect(errorMessage(await rejectionOf(service.getTrip(args)))).toMatch(message);
});

test("refresh_trip gives the view the same trip as get_trip, as data", async () => {
  const args = { line_ref: "10933", stop_code: "21472", time: "08:30", date: "2026-12-20" };
  setSystemTime(new Date("2026-12-19T12:00:00+02:00"));
  try {
    const refreshed = await refreshTrip.call({ service, args });
    expect(refreshed.isError).toBeUndefined();
    expect(refreshed.structuredContent).toEqual(await service.getTrip(args));
  } finally {
    setSystemTime();
  }
});

test("get_trip carries the vehicle's delay on to the stops ahead", async () => {
  // Wednesday 16 Dec 2026, 08:36: the 08:00 bus was at Azrieli (planned 08:30) two minutes ago.
  setSystemTime(new Date("2026-12-16T08:36:00+02:00"));
  vehiclePositions = [
    vehicleAt({
      lat: 32.074584,
      lon: 34.790607,
      recordedAt: "2026-12-16T08:34:00+02:00",
      start: "2026-12-16T08:00:00+02:00",
    }),
  ];
  try {
    const trip = await service.getTrip({ line_ref: "10933", stop_code: "21472", time: "08:30" });
    expect(trip).toMatchObject({
      state: "running",
      trust: "estimated",
      delay_minutes: 4,
      data_age_seconds: 120,
      last_seen: {
        vehicle: "7654321",
        at_stop: { seq: 2, stop_code: "21472" },
        recorded_at: "08:34",
      },
      next_stop: { stop_code: "28627", planned: "08:50", expected: "08:54", minutes: 18 },
    });
    expect(rows(trip.stops).map((stop) => [stop.stop_code, stop.passed, stop.expected])).toEqual([
      ["39907", true, undefined],
      ["21472", true, undefined],
      ["28627", undefined, "08:54"],
    ]);
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("get_trip shows only the timetable, and where the bus was, when its position is too old", async () => {
  setSystemTime(new Date("2026-12-16T08:46:00+02:00"));
  vehiclePositions = [
    vehicleAt({
      lat: 32.074584,
      lon: 34.790607,
      recordedAt: "2026-12-16T08:34:00+02:00",
      start: "2026-12-16T08:00:00+02:00",
    }),
  ];
  try {
    const trip = await service.getTrip({ line_ref: "10933" });
    expect(trip).toMatchObject({
      state: "running",
      trust: "planned",
      last_seen: { delay_minutes: 4, data_age_seconds: 720 },
      next_stop: { stop_code: "28627", planned: "08:50" },
    });
    expect([trip.delay_minutes, rows(trip.stops).at(-1)?.expected]).toEqual([undefined, undefined]);
    expect(String(trip.note)).toContain("too old to estimate from");
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("get_trip falls back to the timetable when Stride doesn't answer", async () => {
  setSystemTime(new Date("2026-12-16T08:10:00+02:00"));
  vehiclePositions = undefined;
  try {
    const trip = await service.getTrip({ line_ref: "10933" });
    expect(trip).toMatchObject({
      state: "running",
      trust: "planned",
      live_data_unavailable: true,
      next_stop: { stop_code: "21472", planned: "08:30" },
    });
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("get_trip of another day never asks for vehicle positions", async () => {
  const before = positionsAsked.length;
  await service.getTrip({ line_ref: "10933", time: "08:00", date: "2026-12-20" });
  expect(positionsAsked).toHaveLength(before);
});

test("get_line_vehicles says which run each vehicle is on, where on it and how late", async () => {
  setSystemTime(new Date("2026-12-16T08:42:00+02:00"));
  const start = "2026-12-16T08:00:00+02:00";
  vehiclePositions = [
    // Half way from Azrieli (planned 08:30) to the central station (08:50), just now.
    vehicleAt({ lat: 32.065, lon: 34.7855, recordedAt: "2026-12-16T08:42:00+02:00", start }),
    // Far from its route, so its place on the run is unknown.
    vehicleAt({ lat: 31.5, lon: 34.8, recordedAt: "2026-12-16T08:40:00+02:00", start }),
    // Older than asked for.
    vehicleAt({ lat: 32.1, lon: 34.8, recordedAt: "2026-12-16T08:20:00+02:00", start }),
    // Its clock is hours ahead.
    vehicleAt({ lat: 32.1, lon: 34.8, recordedAt: "2026-12-16T12:20:00+02:00", start }),
  ];
  try {
    const result = await service.getLineVehicles({ line_ref: "10933" });
    const vehicles = rows(result.vehicles);
    expect(vehicles).toHaveLength(2);
    expect(vehicles[0]).toMatchObject({
      trip_scheduled_start: "08:00",
      trip_date: "2026-12-16",
      after_stop: { seq: 2, stop_code: "21472" },
      delay_minutes: 2,
      age_minutes: 0,
    });
    expect(vehicles[1]).toMatchObject({ trip_scheduled_start: "08:00", age_minutes: 2 });
    expect(vehicles[1]).not.toHaveProperty("delay_minutes");
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("get_line_vehicles leaves out a parked vehicle that still reports this morning's run", async () => {
  setSystemTime(new Date("2026-12-16T21:00:00+02:00"));
  vehiclePositions = [
    // At the central station, where the 08:00 ended at 08:50.
    vehicleAt({
      lat: 32.0557,
      lon: 34.7797,
      recordedAt: "2026-12-16T20:58:00+02:00",
      start: "2026-12-16T08:00:00+02:00",
    }),
  ];
  try {
    expect((await service.getLineVehicles({ line_ref: "10933" })).vehicles).toEqual([]);
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("get_line_vehicles names a run that get_trip then follows", async () => {
  setSystemTime(new Date("2026-12-16T08:36:00+02:00"));
  vehiclePositions = [
    vehicleAt({
      lat: 32.074584,
      lon: 34.790607,
      recordedAt: "2026-12-16T08:34:00+02:00",
      start: "2026-12-16T08:00:00+02:00",
    }),
  ];
  try {
    const [vehicle] = rows((await service.getLineVehicles({ line_ref: "10933" })).vehicles);
    const trip = await service.getTrip({
      line_ref: "10933",
      time: String(vehicle?.trip_scheduled_start),
      date: String(vehicle?.trip_date),
    });
    expect(trip).toMatchObject({
      last_seen: { vehicle: vehicle?.vehicle, delay_minutes: vehicle?.delay_minutes },
    });
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("get_nearby_departures lists each line once, at its nearest stop, soonest first", async () => {
  // Wednesday 16 Dec 2026, 08:15, near the Savidor bus terminal (24068), whose lines are 1 and 347 to Ra'anana.
  setSystemTime(new Date("2026-12-16T08:15:00+02:00"));
  const bus = { stopCode: "24068", vehicleRef: "1", recordedAt: new Date() };
  liveVisits = [
    { ...bus, lineRef: "10934", expectedArrival: new Date("2026-12-16T08:24:00+02:00") },
    { ...bus, lineRef: "13428", expectedArrival: new Date("2026-12-16T08:18:00+02:00") },
    // Another line at the terminal, with no planned call around now.
    { ...bus, lineRef: "10933", expectedArrival: new Date("2026-12-16T08:19:00+02:00") },
  ];
  try {
    const result = await service.getNearbyDepartures({ lat: 32.0834, lon: 34.795, radius_m: 1000 });
    expect(
      rows(result.lines).map((line) => [line.line_number, line.stop_code, rows(line.arrivals)]),
    ).toEqual([
      ["1", "24068", [{ minutes: 3, eta: "08:18", trust: "live", data_age_seconds: 0 }]],
      ["347", "24068", [{ minutes: 9, eta: "08:24", trust: "live", data_age_seconds: 0 }]],
    ]);
    expect(rows(result.lines)[0]?.distance_m).toBeLessThan(50);
    expect(result).toMatchObject({ count: 2, window_minutes: 15 });
  } finally {
    liveVisits = undefined;
    setSystemTime();
  }
});

test.each<EmptyNearbyCase>([
  { name: "no stop is near", at: { lat: 31, lon: 35 }, note: /No stop within 400 m/ },
  {
    name: "nothing leaves soon",
    at: { lat: 32.0834, lon: 34.795 },
    note: /Nothing leaves within 400 m in the next 15 minutes/,
  },
])("get_nearby_departures says so when $name", async ({ at, note }) => {
  // Saturday: no service at all.
  setSystemTime(new Date("2026-12-19T12:00:00+02:00"));
  try {
    const result = await service.getNearbyDepartures(at);
    expect(result).toMatchObject({ count: 0, lines: [] });
    expect(String(result.note)).toMatch(note);
  } finally {
    setSystemTime();
  }
});

test("get_nearby_departures fails when no stop's live data answers", async () => {
  setSystemTime(new Date("2026-12-16T08:15:00+02:00"));
  try {
    const error = await rejectionOf(service.getNearbyDepartures({ lat: 32.0834, lon: 34.795 }));
    expect(errorMessage(error)).toBe("no live data in this test");
  } finally {
    setSystemTime();
  }
});

/**
 * From HaTidhar to the central station: line 347 to Azrieli (08:00 to 08:30), a walk to the station,
 * and the 09:03 train. Or line 347 all the way, whose last stop is at 08:50.
 */
const CHANGE_AT_AZRIELI = {
  legs: [
    { walk_minutes: 5 },
    { from_stop: "39907", to_stop: "21472", line: "347" },
    { walk_minutes: 30 },
    { from_stop: "17038", to_stop: "28627", mode: "rail" },
  ],
};
const ALL_THE_WAY = { legs: [{ from_stop: "39907", to_stop: "28627" }] };

test("get_route_times puts the timetable on ways planned by the caller, and compares them", async () => {
  const times = await service.getRouteTimes({
    ways: [CHANGE_AT_AZRIELI, ALL_THE_WAY],
    date: "2026-12-20",
    depart_after: "07:30",
    departures: 1,
  });
  expect(times).toMatchObject({
    date: "2026-12-20",
    arrives_first: 2,
    fewest_changes: 2,
    least_walking: 2,
  });
  const [changing, direct] = rows(times.ways);
  expect(rows(direct.departures)).toMatchObject([
    { leaves: "08:00", arrives: "08:50", minutes: 50, changes: 0, walk_minutes: 0, status: "ok" },
  ]);
  const [departure] = rows(changing.departures);
  expect(departure).toMatchObject({
    leaves: "07:55",
    arrives: "09:20",
    changes: 1,
    walk_minutes: 35,
  });
  expect(rows(departure.legs)).toMatchObject([
    { walk_minutes: 5 },
    {
      line: { line_ref: "10933", line_number: "347", mode: "bus" },
      from_stop: { stop_code: "39907" },
      to_stop: { stop_code: "21472", name_en: "Azrieli Mall/Menahem Begin Road" },
      leaves: "08:00",
      arrives: "08:30",
      ride_minutes: 30,
      stops: 1,
      trust: "planned",
    },
    { walk_minutes: 30 },
    {
      line: { line_number: "406", mode: "rail" },
      leaves: "09:03",
      change: { status: "ok", minutes: 33, walk_minutes: 30, spare_minutes: 3 },
    },
  ]);
});

test("get_route_times says what a late bus does to the change after it", async () => {
  // The 08:00 bus was at Azrieli, planned 08:30, two minutes late.
  setSystemTime(new Date("2026-12-16T08:34:00+02:00"));
  vehiclePositions = [
    vehicleAt({
      lat: 32.074584,
      lon: 34.790607,
      recordedAt: "2026-12-16T08:32:00+02:00",
      start: "2026-12-16T08:00:00+02:00",
    }),
  ];
  try {
    const times = await service.getRouteTimes({
      ways: [CHANGE_AT_AZRIELI],
      taken: { way: 1, time: "08:00", date: "2026-12-16" },
    });
    const [departure] = rows(rows(times.ways)[0].departures);
    expect(departure).toMatchObject({ under_way: true, leaves: "07:57", status: "tight" });
    expect(rows(departure.legs)[1]).toMatchObject({
      trust: "estimated",
      leaves: "08:00",
      expected_leaves: "08:02",
      expected_arrives: "08:32",
      delay_minutes: 2,
      data_age_seconds: 120,
    });
    expect(rows(departure.legs)[3]).toMatchObject({
      change: { status: "tight", spare_minutes: 1 },
    });
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("get_route_times shows a run that the operators' own feed cancelled, and the next one", async () => {
  setSystemTime(new Date("2026-12-16T08:40:00+02:00"));
  const cancelling = new TransitService({
    config: readConfig({}),
    gtfs: service.gtfs,
    timetable,
    vehicles: { linePositions: async () => await Promise.resolve([]) },
    realtime: {
      providerNames: ["siri"],
      getStopVisits: async ({ stopCode }) =>
        await Promise.resolve({
          stopCode,
          visits: [
            {
              stopCode,
              lineRef: "30103",
              aimedArrival: new Date("2026-12-16T09:03:00+02:00"),
              status: "cancelled",
            },
          ],
          responseTime: new Date(),
          provider: "siri",
        }),
    },
  });
  try {
    const times = await cancelling.getRouteTimes({
      ways: [{ legs: [{ from_stop: "17038", to_stop: "28627" }] }],
      departures: 1,
    });
    expect(rows(rows(times.ways)[0].departures)).toMatchObject([
      { leaves: "09:03", status: "cancelled", legs: [{ trust: "cancelled" }] },
      { date: "2026-12-17", leaves: "00:30", arrives: "01:10", status: "ok" },
    ]);
  } finally {
    setSystemTime();
  }
});

test("get_route_times falls back to the timetable when Stride doesn't answer, and says so", async () => {
  setSystemTime(new Date("2026-12-16T07:50:00+02:00"));
  vehiclePositions = undefined;
  try {
    const times = await service.getRouteTimes({ ways: [ALL_THE_WAY], departures: 1 });
    expect(times).toMatchObject({
      live_data_unavailable: true,
      ways: [{ departures: [{ leaves: "08:00", legs: [{ trust: "planned" }] }] }],
    });
  } finally {
    vehiclePositions = [];
    setSystemTime();
  }
});

test("show_routes puts the assistant's words and pick beside the times, with what asks for them again", async () => {
  // At noon the next 7:30 is tomorrow's, and it stays that day's when the view asks again.
  setSystemTime(new Date("2026-12-19T12:00:00+02:00"));
  const asked = {
    ways: [CHANGE_AT_AZRIELI, ALL_THE_WAY],
    depart_after: "07:30",
    from: "Home",
    to: "The Central Station",
    pick: { way: 2, reason: "No change." },
    language: "en",
  };
  try {
    const shown = await showRoutes.call({ service, args: asked });
    const query = { ...asked, date: "2026-12-20" };
    expect(shown.structuredContent).toMatchObject({
      date: "2026-12-20",
      from: "Home",
      to: "The Central Station",
      pick: asked.pick,
      query,
      view_language: "en",
    });
    const refreshed = await refreshRoutes.call({ service, args: query });
    expect(refreshed.isError).toBeUndefined();
    expect(refreshed.structuredContent).toMatchObject({
      ways: shown.structuredContent?.ways,
      query,
    });
  } finally {
    setSystemTime();
  }
});

test("show_routes drops a pick of a way that isn't there", async () => {
  const shown = await showRoutes.call({
    service,
    args: {
      ways: [ALL_THE_WAY],
      date: "2026-12-20",
      from: "A",
      to: "B",
      pick: { way: 3, reason: "?" },
    },
  });
  expect(shown.isError).toBeUndefined();
  expect(shown.structuredContent?.pick).toBeUndefined();
});

test("get_route_times says why a way has no departure", async () => {
  const times = await service.getRouteTimes({
    ways: [{ legs: [{ from_stop: "21472", to_stop: "39907", line: "347" }] }],
    date: "2026-12-20",
  });
  expect(rows(times.ways)).toEqual([
    {
      way: 1,
      departures: [],
      problem: expect.stringContaining("Nothing on 347 is planned from stop 21472 to stop 39907"),
    },
  ]);
  expect(
    errorMessage(
      await rejectionOf(service.getRouteTimes({ ways: [{ legs: [{ walk_minutes: 5 }] }] })),
    ),
  ).toMatch(/at least one ride/);
});
