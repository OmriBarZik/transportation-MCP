import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadConfig } from "../src/config.ts";
import { readEnv } from "../src/env.ts";
import { parseCurlbus } from "../src/sources/curlbus.ts";
import { GtfsStatic, cacheFilePath } from "../src/sources/gtfs-static.ts";
import { TransitService } from "../src/service.ts";
import { fixtureFiles } from "./fixtures/gtfs.ts";
import type { RealtimeService } from "../src/realtime.ts";

type JsonRecord = Record<string, any>; // oxlint-disable-line typescript/no-explicit-any

/** A GtfsStatic loaded from the in-repo fixtures (no network, no disk). */
function makeGtfs(): GtfsStatic {
  const gtfs = new GtfsStatic({ url: "", maxAgeHours: 24 });
  gtfs.ingest(fixtureFiles);
  gtfs.loadedAt = new Date();
  return gtfs;
}

describe("GtfsStatic", () => {
  const gtfs = makeGtfs();

  it("indexes stops with translations and parsed address", () => {
    const stop = gtfs.getStop("21472");
    assert.ok(stop);
    assert.equal(stop.nameEn, "Azrieli Mall/Menahem Begin Road");
    assert.equal(stop.city, "תל אביב יפו");
    assert.equal(stop.cityEn, "Tel Aviv Yafo");
    assert.equal(stop.street, "דרך מנחם בגין");
  });

  it("searches in Hebrew and English, ignoring quote characters", () => {
    const codes = gtfs.searchStops({ query: "עזריאלי" }).map((stop) => stop.code);
    assert.deepEqual(codes.toSorted(), ["21472", "23014"]);
    assert.equal(gtfs.searchStops({ query: "azrieli mall" })[0].code, "21472");
    assert.equal(gtfs.searchStops({ query: "קקל" })[0].code, "30001");
    assert.equal(gtfs.searchStops({ query: "21472" })[0].code, "21472");
  });

  it("searches by proximity", () => {
    const results = gtfs.searchStops({ lat: 32.0745, lon: 34.7906, radiusMeters: 100 });
    assert.deepEqual(
      results.map((stop) => stop.code),
      ["21472", "23014"],
    );
    assert.ok((results[0].distanceMeters ?? Infinity) < 20);
  });

  it("searches routes by number, operator and text; trains use route_desc as number", () => {
    assert.equal(gtfs.searchRoutes({ lineNumber: "347" }).length, 2);
    assert.equal(gtfs.searchRoutes({ lineNumber: "347", text: "Ra'anana" }).length, 2);
    assert.deepEqual(
      gtfs.searchRoutes({ operator: "dan" }).map((route) => route.id),
      ["13428"],
    );
    const train = gtfs.getRoute("30103");
    assert.equal(train?.shortName, "406");
    assert.equal(train?.mode, "rail");
  });
});

describe("cacheFilePath", () => {
  const cacheDir = mkdtempSync(join(tmpdir(), "gtfs-cache-"));

  it("allows only the fixed GTFS file names inside the cache directory", () => {
    assert.equal(cacheFilePath(cacheDir, "stops.txt"), join(cacheDir, "stops.txt"));
    assert.equal(cacheFilePath(cacheDir, "meta.json"), join(cacheDir, "meta.json"));
    assert.throws(() => cacheFilePath(cacheDir, "../../etc/passwd"), /unexpected cache file/);
    assert.throws(() => cacheFilePath(cacheDir, "trips.txt"), /unexpected cache file/);
  });
});

describe("TransitService.getStopArrivals", () => {
  const body = JSON.parse(
    readFileSync(new URL("./fixtures/curlbus-21472.json", import.meta.url), "utf8"),
  );
  const config = loadConfig(readEnv({}));
  const fakeRealtime = {
    providerNames: ["fake"],
    getStopVisits: async (code: string) => {
      const result = parseCurlbus(code, body);
      // Shift ETAs so they are in the future relative to now.
      const base = result.visits[0].expectedArrival?.getTime() ?? 0;
      result.visits.forEach((visit, index) => {
        const offset = (visit.expectedArrival?.getTime() ?? 0) - base;
        visit.expectedArrival = new Date(Date.now() + (index + 1) * 120_000 + offset);
      });
      return result;
    },
  } as unknown as RealtimeService;
  const service = new TransitService(config, () => {}, {
    gtfs: makeGtfs(),
    realtime: fakeRealtime,
  });

  it("groups by line and enriches from GTFS", async () => {
    const result = (await service.getStopArrivals({ stop_code: "21472" })) as JsonRecord;
    assert.equal(result.stop.name, "קניון עזריאלי/דרך מנחם בגין");
    assert.equal(result.total_arrivals, 3);
    const line347 = result.lines.find((line: JsonRecord) => line.line_number === "347");
    assert.match(line347.operator, /מטרופולין/);
    assert.match(line347.destination, /ת\.מרכזית תל אביב/);
    assert.ok(line347.arrivals[0].minutes >= 1);
    assert.ok(line347.arrivals[0].vehicle_location);
  });

  it("filters by line number", async () => {
    const result = (await service.getStopArrivals({
      stop_code: "21472",
      line: "347",
    })) as JsonRecord;
    assert.equal(result.lines.length, 1);
    assert.equal(result.lines[0].line_ref, "10933");
  });

  it("rejects unknown stops in tools that need GTFS", async () => {
    await assert.rejects(service.getStopSchedule({ stop_code: "99999" }), /not found/);
  });
});

describe("readEnv", () => {
  it("applies defaults and validates types", () => {
    const env = readEnv({});
    assert.equal(env.TRANSIT_TRANSPORT, "stdio");
    assert.equal(env.PORT, 3000);
    assert.equal(env.TRANSIT_REALTIME_PROVIDER, "auto");
    assert.equal(readEnv({ TRANSIT_REALTIME_PROVIDER: "SIRI" }).TRANSIT_REALTIME_PROVIDER, "siri");
    assert.throws(() => readEnv({ PORT: "abc" }), /PORT/);
    assert.throws(() => readEnv({ TRANSIT_TRANSPORT: "carrier-pigeon" }), /TRANSIT_TRANSPORT/);
  });
});
