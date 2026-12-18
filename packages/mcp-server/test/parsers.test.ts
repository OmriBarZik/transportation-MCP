import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseCurlbus } from "../src/sources/curlbus.ts";
import { parseRouteLongName } from "../src/sources/gtfs-static.ts";
import { StopNotFoundError } from "../src/sources/realtime-errors.ts";
import { parseSiriStopMonitoring } from "../src/sources/siri.ts";
import { parseCsv } from "../src/util/csv.ts";

describe("parseCsv", () => {
  it("handles BOM, quoted fields with commas/escaped quotes, CRLF", () => {
    const rows = parseCsv('\uFEFFa,b,c\r\n1,"x, y","he said ""hi"""\r\n2,,z\r\n');
    assert.deepEqual(rows, [
      { a: "1", b: "x, y", c: 'he said "hi"' },
      { a: "2", b: "", c: "z" },
    ]);
  });

  it("treats quotes inside unquoted fields literally (MOT abbreviations)", () => {
    const rows = parseCsv(
      'trans_id,lang,translation\n784/שדרות קק"ל,EN,KKL Blvd/784\nתל אביב יפו,EN,Tel Aviv Yafo\n',
    );
    assert.equal(rows.length, 2);
    assert.equal(rows[0].trans_id, '784/שדרות קק"ל');
    assert.equal(rows[1].translation, "Tel Aviv Yafo");
  });
});

describe("parseRouteLongName", () => {
  it("splits origin/destination stop and city", () => {
    assert.deepEqual(
      parseRouteLongName("דפנה/התדהר-רעננה<->ת.מרכזית תל אביב קומה 6/הורדה-תל אביב יפו-1#"),
      {
        originName: "דפנה/התדהר",
        originCity: "רעננה",
        destinationName: "ת.מרכזית תל אביב קומה 6/הורדה",
        destinationCity: "תל אביב יפו",
      },
    );
  });

  it("keeps hyphens inside stop names", () => {
    const endpoints = parseRouteLongName(
      "ת. רכבת תל אביב - סבידור/דרך נמיר-תל אביב יפו<->מסוף רעננה-רעננה-2א",
    );
    assert.equal(endpoints.originName, "ת. רכבת תל אביב - סבידור/דרך נמיר");
    assert.equal(endpoints.destinationCity, "רעננה");
  });
});

describe("parseCurlbus", () => {
  const body = JSON.parse(
    readFileSync(new URL("./fixtures/curlbus-21472.json", import.meta.url), "utf8"),
  );

  it("normalises visits", () => {
    const result = parseCurlbus("21472", body);
    assert.equal(result.visits.length, 3);
    const [visit] = result.visits;
    assert.equal(visit.lineNumber, "347");
    assert.equal(visit.lineRef, "10933");
    assert.equal(visit.operatorRef, "15");
    assert.equal(visit.expectedArrival?.toISOString(), "2026-12-15T07:38:00.000Z");
    assert.deepEqual(visit.vehicleLocation, { lat: 32.080928, lon: 34.794162 });
  });

  it("maps invalid stop errors", () => {
    assert.throws(
      () => parseCurlbus("1", { errors: ["Invalid stop code 1\n"] }),
      StopNotFoundError,
    );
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
                  FramedVehicleJourneyRef: {
                    DataFrameRef: "2026-12-15",
                    DatedVehicleJourneyRef: "585485663",
                  },
                  PublishedLineName: "347",
                  OperatorRef: "15",
                  DestinationRef: "28627",
                  OriginAimedDepartureTime: "2026-12-15T08:24:00+02:00",
                  VehicleLocation: { Longitude: "34.794162", Latitude: "32.080928" },
                  VehicleRef: "69546403",
                  MonitoredCall: {
                    StopPointRef: "21472",
                    ExpectedArrivalTime: "2026-12-15T09:38:00+02:00",
                    DistanceFromStop: "850",
                  },
                },
              },
            ],
          },
        ],
      },
    },
  };

  it("parses MOT SIRI JSON", () => {
    const result = parseSiriStopMonitoring("21472", sample);
    assert.equal(result.visits.length, 1);
    const [visit] = result.visits;
    assert.equal(visit.lineNumber, "347");
    assert.equal(visit.lineRef, "10933");
    assert.equal(visit.operatorRef, "15");
    assert.equal(visit.vehicleRef, "69546403");
    assert.equal(visit.tripRef, "585485663");
    assert.equal(visit.distanceFromStopMeters, 850);
    assert.deepEqual(visit.vehicleLocation, { lat: 32.080928, lon: 34.794162 });
    assert.equal(visit.expectedArrival?.toISOString(), "2026-12-15T07:38:00.000Z");
  });

  it("accepts single-object (non-array) deliveries and {value} wrappers", () => {
    const alternative = {
      Siri: {
        ServiceDelivery: {
          StopMonitoringDelivery: {
            MonitoredStopVisit: {
              MonitoredVehicleJourney: {
                LineRef: { value: "1" },
                PublishedLineName: ["5"],
                MonitoredCall: { ExpectedArrivalTime: "2026-12-15T09:38:00+02:00" },
              },
            },
          },
        },
      },
    };
    const result = parseSiriStopMonitoring("1", alternative);
    assert.equal(result.visits[0].lineRef, "1");
    assert.equal(result.visits[0].lineNumber, "5");
  });

  it("raises SIRI error conditions", () => {
    assert.throws(
      () =>
        parseSiriStopMonitoring("1", {
          Siri: {
            ServiceDelivery: {
              StopMonitoringDelivery: [
                { Status: false, ErrorCondition: { Description: "Invalid key" } },
              ],
            },
          },
        }),
      /Invalid key/,
    );
  });
});
