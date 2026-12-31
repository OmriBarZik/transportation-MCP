import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { parseCurlbus } from "../src/sources/curlbus.ts";
import { parseRouteLongName } from "../src/sources/gtfs-static.ts";
import { StopNotFoundError } from "../src/sources/realtime-errors.ts";
import { readTextLimited } from "../src/util/http.ts";
import { parseSiriStopMonitoring } from "../src/sources/siri.ts";
import { parseCsv } from "../src/util/csv.ts";
import { delayMinutes, isCancelled, matchPlanned } from "../src/live-delay.ts";

test("parseCsv handles BOM, quoted fields with commas/escaped quotes, CRLF", () => {
  const rows = parseCsv('\uFEFFa,b,c\r\n1,"x, y","he said ""hi"""\r\n2,,z\r\n');
  expect(rows).toEqual([
    { a: "1", b: "x, y", c: 'he said "hi"' },
    { a: "2", b: "", c: "z" },
  ]);
});

test("parseCsv treats quotes inside unquoted fields literally (MOT abbreviations)", () => {
  const rows = parseCsv(
    'trans_id,lang,translation\n784/שדרות קק"ל,EN,KKL Blvd/784\nתל אביב יפו,EN,Tel Aviv Yafo\n',
  );
  expect(rows.length).toBe(2);
  expect(rows[0].trans_id).toBe('784/שדרות קק"ל');
  expect(rows[1].translation).toBe("Tel Aviv Yafo");
});

test("parseRouteLongName splits origin/destination stop and city", () => {
  expect(
    parseRouteLongName("דפנה/התדהר-רעננה<->ת.מרכזית תל אביב קומה 6/הורדה-תל אביב יפו-1#"),
  ).toEqual({
    originName: "דפנה/התדהר",
    originCity: "רעננה",
    destinationName: "ת.מרכזית תל אביב קומה 6/הורדה",
    destinationCity: "תל אביב יפו",
  });
});

test("parseRouteLongName keeps hyphens inside stop names", () => {
  const endpoints = parseRouteLongName(
    "ת. רכבת תל אביב - סבידור/דרך נמיר-תל אביב יפו<->מסוף רעננה-רעננה-2א",
  );
  expect(endpoints.originName).toBe("ת. רכבת תל אביב - סבידור/דרך נמיר");
  expect(endpoints.destinationCity).toBe("רעננה");
});

const body: unknown = JSON.parse(
  readFileSync(new URL("./fixtures/curlbus-21472.json", import.meta.url), "utf8"),
);

test("parseCurlbus normalises visits", () => {
  const result = parseCurlbus({ stopCode: "21472", body });
  expect(result.visits.length).toBe(3);
  const [visit] = result.visits;
  expect(visit.lineNumber).toBe("347");
  expect(visit.lineRef).toBe("10933");
  expect(visit.operatorRef).toBe("15");
  expect(visit.expectedArrival?.toISOString()).toBe("2026-12-15T07:38:00.000Z");
  expect(visit.vehicleLocation).toEqual({ lat: 32.080928, lon: 34.794162 });
});

test("parseCurlbus maps invalid stop errors", () => {
  expect(() =>
    parseCurlbus({ stopCode: "1", body: { errors: ["Invalid stop code 1\n"] } }),
  ).toThrow(StopNotFoundError);
});

test.each([
  ["a rate limit's body", { message: "Too many requests" }],
  ["an empty object", {}],
  ["null visits", { errors: null, visits: null }],
])("parseCurlbus fails on %s instead of reading it as no arrivals", (_name, answer) => {
  expect(() => parseCurlbus({ stopCode: "21472", body: answer })).toThrow("no visits");
});

test("parseCurlbus reads a stop with nothing coming as no arrivals", () => {
  const answer = { errors: null, visits: { "21472": [] } };
  expect(parseCurlbus({ stopCode: "21472", body: answer }).visits).toEqual([]);
});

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

test("parseSiriStopMonitoring parses MOT SIRI JSON", () => {
  const result = parseSiriStopMonitoring({ stopCode: "21472", body: sample });
  expect(result.visits.length).toBe(1);
  const [visit] = result.visits;
  expect(visit.lineNumber).toBe("347");
  expect(visit.lineRef).toBe("10933");
  expect(visit.operatorRef).toBe("15");
  expect(visit.vehicleRef).toBe("69546403");
  expect(visit.tripRef).toBe("585485663");
  expect(visit.distanceFromStopMeters).toBe(850);
  expect(visit.vehicleLocation).toEqual({ lat: 32.080928, lon: 34.794162 });
  expect(visit.expectedArrival?.toISOString()).toBe("2026-12-15T07:38:00.000Z");
});

test("parseSiriStopMonitoring accepts single-object (non-array) deliveries and {value} wrappers", () => {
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
  const result = parseSiriStopMonitoring({ stopCode: "1", body: alternative });
  expect(result.visits[0].lineRef).toBe("1");
  expect(result.visits[0].lineNumber).toBe("5");
});

test("parseSiriStopMonitoring raises SIRI error conditions", () => {
  expect(() =>
    parseSiriStopMonitoring({
      stopCode: "1",
      body: {
        Siri: {
          ServiceDelivery: {
            StopMonitoringDelivery: [
              { Status: false, ErrorCondition: { Description: "Invalid key" } },
            ],
          },
        },
      },
    }),
  ).toThrow(/Invalid key/);
});

test("parseSiriStopMonitoring reads the arrival status, platform and planned time", () => {
  const call = {
    StopPointRef: "17038",
    AimedArrivalTime: "2026-12-15T09:03:00+02:00",
    ArrivalStatus: "cancelled",
    ArrivalPlatformName: "3",
  };
  const cancelledBody = {
    Siri: {
      ServiceDelivery: {
        StopMonitoringDelivery: {
          MonitoredStopVisit: {
            MonitoredVehicleJourney: {
              LineRef: "30103",
              PublishedLineName: "406",
              MonitoredCall: call,
            },
          },
        },
      },
    },
  };
  const [visit] = parseSiriStopMonitoring({ stopCode: "17038", body: cancelledBody }).visits;
  expect(visit.status).toBe("cancelled");
  expect(visit.platform).toBe("3");
  expect(visit.aimedArrival?.toISOString()).toBe("2026-12-15T07:03:00.000Z");
  expect(visit.expectedArrival).toBeUndefined();
});

/** An instant on 16 Dec 2026, Israel time. */
function at(time: string): Date {
  return new Date(`2026-12-16T${time}:00+02:00`);
}

test("matchPlanned picks the nearest planned call a live ETA can belong to", () => {
  const planned = [at("05:00"), at("08:50"), at("09:03"), at("09:30")];
  expect(matchPlanned({ expected: at("09:10"), planned })).toEqual(at("09:03"));
  // Running late: the only planned call is hours earlier, but within 4 hours.
  expect(matchPlanned({ expected: at("11:00"), planned: [at("08:50")] })).toEqual(at("08:50"));
  // Too far either way: no match rather than a wrong one.
  expect(
    matchPlanned({ expected: at("10:00"), planned: [at("05:00"), at("10:30")] }),
  ).toBeUndefined();
  expect(delayMinutes({ expected: at("09:10"), planned: at("09:03") })).toBe(7);
  expect(delayMinutes({ expected: at("09:01"), planned: at("09:03") })).toBe(-2);
  expect(isCancelled("Cancelled")).toBe(true);
  expect(isCancelled("onTime")).toBe(false);
  expect(isCancelled(undefined)).toBe(false);
});

test("readTextLimited reads bodies up to the cap and refuses larger ones", async () => {
  expect(
    await readTextLimited({ response: new Response("hello"), maxBytes: 5, label: "test" }),
  ).toBe("hello");
  const declared = new Response("x", { headers: { "content-length": "999" } });
  expect(
    await rejectionMessage(readTextLimited({ response: declared, maxBytes: 5, label: "test" })),
  ).toContain("larger than 5");
  const streamed = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("abc"));
        controller.enqueue(new TextEncoder().encode("def"));
        controller.close();
      },
    }),
  );
  expect(
    await rejectionMessage(readTextLimited({ response: streamed, maxBytes: 5, label: "test" })),
  ).toContain("larger than 5");
});

async function rejectionMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "(resolved)";
}
