import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GtfsStatic } from "../src/sources/gtfs-static.js";
import { TransitService } from "../src/service.js";
import { loadConfig } from "../src/config.js";
import { parseCurlbus } from "../src/sources/curlbus.js";
import { RealtimeService } from "../src/realtime.js";
import { fixtureFiles } from "./fixtures/gtfs.js";

function makeGtfs() {
  const g = new GtfsStatic({ url: "", cacheDir: "", maxAgeHours: 24 });
  g.ingest(fixtureFiles);
  g.loadedAt = new Date();
  return g;
}

describe("GtfsStatic", () => {
  const g = makeGtfs();
  it("indexes stops with translations and parsed address", () => {
    const s = g.getStop("21472")!;
    expect(s.nameEn).toBe("Azrieli Mall/Menahem Begin Road");
    expect(s.city).toBe("תל אביב יפו");
    expect(s.cityEn).toBe("Tel Aviv Yafo");
    expect(s.street).toBe("דרך מנחם בגין");
  });
  it("searches in Hebrew and English, ignoring quote characters", () => {
    expect(g.searchStops({ query: "עזריאלי" }).map((s) => s.code).sort()).toEqual(["21472", "23014"]);
    expect(g.searchStops({ query: "azrieli mall" })[0].code).toBe("21472");
    expect(g.searchStops({ query: "קקל" })[0].code).toBe("30001");
    expect(g.searchStops({ query: "21472" })[0].code).toBe("21472");
  });
  it("searches by proximity", () => {
    const r = g.searchStops({ lat: 32.0745, lon: 34.7906, radiusMeters: 100 });
    expect(r.map((s) => s.code)).toEqual(["21472", "23014"]);
    expect(r[0].distanceMeters).toBeLessThan(20);
  });
  it("searches routes by number, operator and text; trains use route_desc as number", () => {
    expect(g.searchRoutes({ lineNumber: "347" })).toHaveLength(2);
    expect(g.searchRoutes({ lineNumber: "347", text: "Ra'anana" })).toHaveLength(2);
    expect(g.searchRoutes({ operator: "dan" }).map((r) => r.id)).toEqual(["13428"]);
    const train = g.getRoute("30103")!;
    expect(train.shortName).toBe("406");
    expect(train.mode).toBe("rail");
  });
});

describe("TransitService.getStopArrivals", () => {
  const body = JSON.parse(readFileSync(new URL("./fixtures/curlbus-21472.json", import.meta.url), "utf8"));
  const cfg = loadConfig({});
  const fakeRealtime = {
    providerNames: ["fake"],
    getStopVisits: async (code: string) => {
      const r = parseCurlbus(code, body);
      // Shift ETAs so they are in the future relative to now.
      const base = r.visits[0].expectedArrival!.getTime();
      r.visits.forEach((v, i) => (v.expectedArrival = new Date(Date.now() + (i + 1) * 120_000 + (v.expectedArrival!.getTime() - base))));
      return r;
    },
  } as unknown as RealtimeService;
  const svc = new TransitService(cfg, () => {}, { gtfs: makeGtfs(), realtime: fakeRealtime });

  it("groups by line and enriches from GTFS", async () => {
    const r: any = await svc.getStopArrivals({ stop_code: "21472" });
    expect(r.stop.name).toBe("קניון עזריאלי/דרך מנחם בגין");
    expect(r.total_arrivals).toBe(3);
    const l347 = r.lines.find((l: any) => l.line_number === "347");
    expect(l347.operator).toContain("מטרופולין");
    expect(l347.destination).toContain("ת.מרכזית תל אביב");
    expect(l347.arrivals[0].minutes).toBeGreaterThanOrEqual(1);
    expect(l347.arrivals[0].vehicle_location).toBeDefined();
  });

  it("filters by line number", async () => {
    const r: any = await svc.getStopArrivals({ stop_code: "21472", line: "347" });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].line_ref).toBe("10933");
  });

  it("rejects unknown stops in tools that need GTFS", async () => {
    await expect(svc.getStopSchedule({ stop_code: "99999" })).rejects.toThrow(/not found/);
  });
});
