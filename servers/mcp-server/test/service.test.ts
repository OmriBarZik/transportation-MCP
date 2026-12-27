import { mkdtempSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { readConfig } from "../src/config.ts";
import { errorMessage } from "../src/errors.ts";
import { parseCurlbus } from "../src/sources/curlbus.ts";
import { GtfsStatic, cacheFilePath } from "../src/sources/gtfs-static.ts";
import { hasHebrew, typedOnEnglishKeyboard } from "../src/sources/station-aliases.ts";
import { TransitService } from "../src/service.ts";
import { fixtureFiles } from "./fixtures/gtfs.ts";
import type { RealtimeSource } from "../src/service.types.ts";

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

/** A GtfsStatic loaded from the in-repo fixtures (no network, no disk). */
function makeGtfs(): GtfsStatic {
  const gtfs = new GtfsStatic({ url: "", maxAgeHours: 24 });
  gtfs.ingest(fixtureFiles);
  gtfs.loadedAt = new Date();
  return gtfs;
}

const gtfs = makeGtfs();

test("GtfsStatic indexes stops with translations and parsed address", () => {
  const stop = gtfs.getStop("21472");
  expect(stop).toBeTruthy();
  expect(stop?.nameEn).toBe("Azrieli Mall/Menahem Begin Road");
  expect(stop?.city).toBe("תל אביב יפו");
  expect(stop?.cityEn).toBe("Tel Aviv Yafo");
  expect(stop?.street).toBe("דרך מנחם בגין");
});

test("GtfsStatic searches in Hebrew and English, ignoring quote characters", () => {
  const codes = gtfs.searchStops({ query: "עזריאלי" }).map((stop) => stop.code);
  // The two Azrieli Mall stops, and HaShalom station, which people call "עזריאלי".
  expect(codes.toSorted()).toEqual(["17046", "21472", "23014"]);
  expect(gtfs.searchStops({ query: "azrieli mall" })[0].code).toBe("21472");
  expect(gtfs.searchStops({ query: "קקל" })[0].code).toBe("30001");
  expect(gtfs.searchStops({ query: "21472" })[0].code).toBe("21472");
});

test("GtfsStatic translates names whose gershayim are spelled differently from translations.txt", () => {
  const quoted = new GtfsStatic({ url: "", maxAgeHours: 24 });
  quoted.ingest({
    ...fixtureFiles,
    "translations.txt": `${fixtureFiles["translations.txt"]}נתב"ג,EN,Ben Gurion Airport\n`,
    "stops.txt": `${fixtureFiles["stops.txt"]}37359,17090,נתב''ג,,32.00036,34.870481,0,,\n`,
  });
  expect(quoted.getStop("17090")?.nameEn).toBe("Ben Gurion Airport");
  expect(quoted.translate({ hebrew: "נתב''ג" })).toBe("Ben Gurion Airport");
});

test("GtfsStatic finds train stations by the names people use, in either language", () => {
  const stations = makeGtfs();
  const first = (query: string) => stations.searchStops({ query })[0]?.code;
  expect(first("Savidor")).toBe("17038");
  expect(first("ארלוזרוב")).toBe("17038");
  expect(first("Tel Aviv Savidor")).toBe("17038");
  expect(first("tel aviv merkaz")).toBe("17038");
  // "סבידור" and "תל אביב מרכז" typed with the keyboard left on English.
  expect(first("xchsur")).toBe("17038");
  expect(first(",k tchc nrfz")).toBe("17038");
  expect(stations.getStop("17038")?.aliases).toContain("Savidor");
  expect(stations.getStop("21472")?.aliases).toBeUndefined();
});

test("typedOnEnglishKeyboard maps Hebrew letters to the keys they sit on", () => {
  expect(typedOnEnglishKeyboard("סבידור")).toBe("xchsur");
  expect(typedOnEnglishKeyboard("תל אביב 3")).toBe(",k tchc 3");
  expect(hasHebrew("Savidor")).toBe(false);
  expect(hasHebrew("סבידור")).toBe(true);
});

test("GtfsStatic searches by proximity", () => {
  const results = gtfs.searchStops({ lat: 32.0745, lon: 34.7906, radiusMeters: 100 });
  expect(results.map((stop) => stop.code)).toEqual(["21472", "23014"]);
  expect((results[0].distanceMeters ?? Infinity) < 20).toBeTruthy();
});

test("GtfsStatic searches routes by number, operator and text; trains use route_desc as number", () => {
  expect(gtfs.searchRoutes({ lineNumber: "347" }).length).toBe(2);
  expect(gtfs.searchRoutes({ lineNumber: "347", text: "Ra'anana" }).length).toBe(2);
  expect(gtfs.searchRoutes({ operator: "dan" }).map((route) => route.id)).toEqual(["13428"]);
  const train = gtfs.getRoute("30103");
  expect(train?.shortName).toBe("406");
  expect(train?.mode).toBe("rail");
});

const cacheDir = mkdtempSync(join(tmpdir(), "gtfs-cache-"));

test("cacheFilePath allows only the fixed GTFS file names inside the cache directory", () => {
  expect(cacheFilePath({ cacheDir, fileName: "stops.txt" })).toBe(join(cacheDir, "stops.txt"));
  expect(cacheFilePath({ cacheDir, fileName: "meta.json" })).toBe(join(cacheDir, "meta.json"));
  expect(() => cacheFilePath({ cacheDir, fileName: "../../etc/passwd" })).toThrow(
    /unexpected cache file/,
  );
  expect(() => cacheFilePath({ cacheDir, fileName: "trips.txt" })).toThrow(/unexpected cache file/);
});

const body: unknown = JSON.parse(
  readFileSync(new URL("./fixtures/curlbus-21472.json", import.meta.url), "utf8"),
);
const config = readConfig({});
const fakeRealtime: RealtimeSource = {
  providerNames: ["fake"],
  getStopVisits: ({ stopCode }) => {
    const result = parseCurlbus({ stopCode, body });
    // Shift ETAs so they are in the future relative to now.
    const base = result.visits[0].expectedArrival?.getTime() ?? 0;
    result.visits.forEach((visit, index) => {
      const offset = (visit.expectedArrival?.getTime() ?? 0) - base;
      visit.expectedArrival = new Date(Date.now() + (index + 1) * 120_000 + offset);
    });
    return Promise.resolve(result);
  },
};
const service = new TransitService({ config, gtfs: makeGtfs(), realtime: fakeRealtime });

test("TransitService.getStopArrivals groups by line and enriches from GTFS", async () => {
  const result = await service.getStopArrivals({ stop_code: "21472" });
  expect(result).toMatchObject({
    stop: { name: "קניון עזריאלי/דרך מנחם בגין" },
    total_arrivals: 3,
  });
  const line347 = rows(result.lines).find((line) => line.line_number === "347");
  expect(line347?.operator).toMatch(/מטרופולין/);
  expect(line347?.destination).toMatch(/ת\.מרכזית תל אביב/);
  const [firstArrival] = rows(line347?.arrivals);
  expect(firstArrival?.minutes).toBeGreaterThanOrEqual(1);
  expect(firstArrival?.vehicle_location).toBeTruthy();
});

test("TransitService.getStopArrivals filters by line number", async () => {
  const result = await service.getStopArrivals({ stop_code: "21472", line: "347" });
  expect(rows(result.lines)).toHaveLength(1);
  expect(rows(result.lines)[0]?.line_ref).toBe("10933");
});

test("TransitService.getStopArrivals marks Stride estimates and shows when each position was recorded", async () => {
  const estimating: RealtimeSource = {
    providerNames: ["stride"],
    getStopVisits: async (props) => {
      const result = await fakeRealtime.getStopVisits(props);
      const recordedAt = new Date(Date.now() - 180_000);
      return {
        ...result,
        visits: result.visits.map((visit) => ({ ...visit, recordedAt })),
        provider: "stride",
        note: "estimated from positions",
      };
    },
  };
  const estimated = new TransitService({ config, gtfs: makeGtfs(), realtime: estimating });
  const result = await estimated.getStopArrivals({ stop_code: "21472" });
  expect(result.estimated).toBe(true);
  expect(String(result.note)).toStartWith("estimated from positions ");
  const [firstArrival] = rows(rows(result.lines)[0]?.arrivals);
  expect(firstArrival?.recorded_at).toMatch(/^\d{2}:\d{2}$/);
  expect(firstArrival).toMatchObject({ trust: "estimated" });
  expect(Number(firstArrival?.data_age_seconds)).toBeGreaterThanOrEqual(175);
  // Live SIRI answers carry neither.
  const live = await service.getStopArrivals({ stop_code: "21472" });
  expect(live.estimated).toBeUndefined();
  expect(rows(rows(live.lines)[0]?.arrivals)[0]?.recorded_at).toBeUndefined();
});

test("TransitService.getStopArrivals lists planned times, not estimates, when Stride is too far behind", async () => {
  const newestPosition = new Date(Date.now() - 16 * 60_000);
  const behind: RealtimeSource = {
    providerNames: ["stride"],
    getStopVisits: async (props) => {
      const result = await fakeRealtime.getStopVisits(props);
      return {
        ...result,
        // Planned calls: a line and a time, no vehicle.
        visits: result.visits.map((visit) => ({
          stopCode: visit.stopCode,
          lineRef: visit.lineRef,
          lineNumber: visit.lineNumber,
          expectedArrival: visit.expectedArrival,
        })),
        responseTime: newestPosition,
        provider: "stride",
        note: "Live data is behind.",
        liveBehind: { newestPosition },
      };
    },
  };
  const result = await new TransitService({
    config,
    gtfs: makeGtfs(),
    realtime: behind,
  }).getStopArrivals({ stop_code: "21472" });
  const arrivals = rows(result.lines).flatMap((line) => rows(line.arrivals));
  expect({
    estimated: result.estimated,
    plannedFallback: result.planned_fallback,
    behindMinutes: result.live_data_behind_minutes,
    trust: [...new Set(arrivals.map((arrival) => arrival.trust))],
    note: String(result.note).startsWith("Live data is behind. "),
  }).toEqual({
    estimated: undefined,
    plannedFallback: true,
    behindMinutes: 16,
    trust: ["planned"],
    note: true,
  });
});

test("TransitService.getStopArrivals gives a planned arrival no delay, so it never reads as on time", async () => {
  const plannedOnly: RealtimeSource = {
    providerNames: ["stride"],
    getStopVisits: async (props) => {
      const result = await fakeRealtime.getStopVisits(props);
      return {
        ...result,
        // A planned call that also carries its timetable time (as trains get one).
        visits: result.visits.map((visit) => ({
          stopCode: visit.stopCode,
          lineRef: visit.lineRef,
          lineNumber: visit.lineNumber,
          expectedArrival: visit.expectedArrival,
          aimedArrival: visit.expectedArrival,
          fromTimetable: true,
        })),
        provider: "stride",
        note: "Live data is behind.",
        liveBehind: {},
      };
    },
  };
  const result = await new TransitService({
    config,
    gtfs: makeGtfs(),
    realtime: plannedOnly,
  }).getStopArrivals({ stop_code: "21472" });
  const arrivals = rows(result.lines).flatMap((line) => rows(line.arrivals));
  expect(arrivals.filter((arrival) => "delay_minutes" in arrival)).toEqual([]);
});

test("TransitService.getStopArrivals says how far to trust each live arrival and the whole answer", async () => {
  const result = await service.getStopArrivals({ stop_code: "21472" });
  const arrivals = rows(result.lines).flatMap((line) => rows(line.arrivals));
  expect(arrivals.map((arrival) => arrival.trust)).toEqual(arrivals.map(() => "live"));
  expect(arrivals.filter((arrival) => typeof arrival.data_age_seconds !== "number")).toEqual([]);
  expect(typeof result.data_age_seconds).toBe("number");
  expect(String(result.note)).toContain("trust");
});

test("TransitService.getStopArrivals rejects unknown stops in tools that need GTFS", async () => {
  const error = await rejectionOf(service.getStopSchedule({ stop_code: "99999" }));
  expect(errorMessage(error)).toMatch(/not found/);
});

test("readConfig applies defaults and validates types", () => {
  const defaults = readConfig({});
  expect(defaults.host).toBe("127.0.0.1");
  expect(defaults.port).toBe(3000);
  expect(defaults.realtimeProvider).toBe("auto");
  expect(defaults.curlbusRelayUrl).toBe("http://127.0.0.1:3001");
  expect(readConfig({ TRANSIT_REALTIME_PROVIDER: "SIRI" }).realtimeProvider).toBe("siri");
  expect(readConfig({ STRIDE_URL: "https://stride.example/" }).strideUrl).toBe(
    "https://stride.example",
  );
  expect(() => readConfig({ PORT: "abc" })).toThrow(/PORT/);
  expect(() => readConfig({ TRANSIT_REALTIME_PROVIDER: "carrier-pigeon" })).toThrow(
    /TRANSIT_REALTIME_PROVIDER/,
  );
  expect(readConfig({ LOG_LEVEL: "debug" }).logLevel).toBe("debug");
  expect(() => readConfig({ LOG_LEVEL: "loud" })).toThrow(/LOG_LEVEL/);
  expect(readConfig({ MOT_SIRI_API_KEY: "" }).motSiriKey).toBeUndefined();
});

test("TransitService search_stops shows a station's other names", async () => {
  const result = await service.searchStops({ query: "Savidor" });
  const [station] = rows(result.stops);
  expect(station).toMatchObject({ stop_code: "17038", name: "תל אביב מרכז" });
  expect(station?.also_known_as).toEqual(expect.arrayContaining(["Savidor", "ארלוזרוב"]));
});
