import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseCsv } from "../src/util/csv.js";
import { parseRouteLongName } from "../src/sources/gtfs-static.js";
import { parseCurlbus } from "../src/sources/curlbus.js";
import { parseSiriStopMonitoring } from "../src/sources/siri.js";
import { StopNotFoundError } from "../src/sources/realtime-types.js";

describe("parseCsv", () => {
  it("handles BOM, quoted fields with commas/escaped quotes, CRLF", () => {
    const rows = parseCsv('﻿a,b,c\r\n1,"x, y","he said ""hi"""\r\n2,,z\r\n');
    expect(rows).toEqual([
      { a: "1", b: "x, y", c: 'he said "hi"' },
      { a: "2", b: "", c: "z" },
    ]);
  });

  it("treats quotes inside unquoted fields literally (MOT abbreviations)", () => {
    const rows = parseCsv('trans_id,lang,translation\n784/שדרות קק"ל,EN,KKL Blvd/784\nתל אביב יפו,EN,Tel Aviv Yafo\n');
    expect(rows).toHaveLength(2);
    expect(rows[0].trans_id).toBe('784/שדרות קק"ל');
    expect(rows[1].translation).toBe("Tel Aviv Yafo");
  });
});

describe("parseRouteLongName", () => {
  it("splits origin/destination stop and city", () => {
    expect(parseRouteLongName("דפנה/התדהר-רעננה<->ת.מרכזית תל אביב קומה 6/הורדה-תל אביב יפו-1#")).toEqual({
      originName: "דפנה/התדהר",
      originCity: "רעננה",
      destinationName: "ת.מרכזית תל אביב קומה 6/הורדה",
      destinationCity: "תל אביב יפו",
    });
  });
  it("keeps hyphens inside stop names", () => {
    const r = parseRouteLongName("ת. רכבת תל אביב - סבידור/דרך נמיר-תל אביב יפו<->מסוף רעננה-רעננה-2א");
    expect(r.originName).toBe("ת. רכבת תל אביב - סבידור/דרך נמיר");
    expect(r.destinationCity).toBe("רעננה");
  });
});

describe("parseCurlbus", () => {
  const body = JSON.parse(readFileSync(new URL("./fixtures/curlbus-21472.json", import.meta.url), "utf8"));
  it("normalises visits", () => {
    const r = parseCurlbus("21472", body);
    expect(r.visits).toHaveLength(3);
    const v = r.visits[0];
    expect(v.lineNumber).toBe("347");
    expect(v.lineRef).toBe("10933");
    expect(v.operatorRef).toBe("15");
    expect(v.expectedArrival?.toISOString()).toBe("2026-12-15T07:38:00.000Z");
    expect(v.vehicleLocation).toEqual({ lat: 32.080928, lon: 34.794162 });
  });
  it("maps invalid stop errors", () => {
    expect(() => parseCurlbus("1", { errors: ["Invalid stop code 1\n"] })).toThrow(StopNotFoundError);
  });
});

describe("parseSiriStopMonitoring", () => {
  const sample = {
    Siri: {
      ServiceDelivery: {
        ResponseTimestamp: "2026-12-15T09:36:00+02:00",
        StopMonitoringDelivery: [
          {
            version: "2.8",
            Status: "true",
            MonitoredStopVisit: [
              {
                RecordedAtTime: "2026-12-15T09:35:40+02:00",
                MonitoringRef: "21472",
                MonitoredVehicleJourney: {
                  LineRef: "10933",
                  DirectionRef: "1",
                  FramedVehicleJourneyRef: { DataFrameRef: "2026-12-15", DatedVehicleJourneyRef: "585485663" },
                  PublishedLineName: "347",
                  OperatorRef: "15",
                  DestinationRef: "28627",
                  OriginAimedDepartureTime: "2026-12-15T08:24:00+02:00",
                  VehicleLocation: { Longitude: "34.794162", Latitude: "32.080928" },
                  VehicleRef: "69546403",
                  MonitoredCall: { StopPointRef: "21472", ExpectedArrivalTime: "2026-12-15T09:38:00+02:00", DistanceFromStop: "850" },
                },
              },
            ],
          },
        ],
      },
    },
  };
  it("parses MOT SIRI JSON", () => {
    const r = parseSiriStopMonitoring("21472", sample);
    expect(r.visits).toHaveLength(1);
    expect(r.visits[0]).toMatchObject({
      lineNumber: "347",
      lineRef: "10933",
      operatorRef: "15",
      vehicleRef: "69546403",
      tripRef: "585485663",
      distanceFromStopMeters: 850,
      vehicleLocation: { lat: 32.080928, lon: 34.794162 },
    });
    expect(r.visits[0].expectedArrival?.toISOString()).toBe("2026-12-15T07:38:00.000Z");
  });
  it("accepts single-object (non-array) deliveries and {value} wrappers", () => {
    const alt = {
      Siri: {
        ServiceDelivery: {
          StopMonitoringDelivery: {
            MonitoredStopVisit: {
              MonitoredVehicleJourney: { LineRef: { value: "1" }, PublishedLineName: ["5"], MonitoredCall: { ExpectedArrivalTime: "2026-12-15T09:38:00+02:00" } },
            },
          },
        },
      },
    };
    const r = parseSiriStopMonitoring("1", alt);
    expect(r.visits[0].lineRef).toBe("1");
    expect(r.visits[0].lineNumber).toBe("5");
  });
  it("raises SIRI error conditions", () => {
    expect(() =>
      parseSiriStopMonitoring("1", {
        Siri: { ServiceDelivery: { StopMonitoringDelivery: [{ Status: false, ErrorCondition: { Description: "Invalid key" } }] } },
      }),
    ).toThrow(/Invalid key/);
  });
});
