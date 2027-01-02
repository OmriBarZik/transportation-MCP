import { buildZip } from "../fixtures/zip.ts";
import { israelLocalToUtc, toIsraelIso } from "../../src/util/time.ts";
import type { StrideSiriRoute, StrideVehicleLocation } from "../../src/sources/stride.types.ts";
import type {
  ArrivalProps,
  BusProps,
  CityLine,
  CityStop,
  CurlbusAnswerProps,
} from "./world.types.ts";

/** The day and time every UI test starts at: a Wednesday morning in Israel. */
export const TODAY = "2026-12-16";
export const NOW = israelLocalToUtc({ date: TODAY, time: "09:11" });

const CITY = { name: "עיר הדוגמה", nameEn: "Sample City" };
const LON = 34.8;
const MINUTES_BETWEEN_STOPS = 3;

/** The made-up city: stops from south to north on one straight street, about 550 metres apart. */
export const STOPS: CityStop[] = [
  { id: "1", code: "50001", name: "מסוף הדרום", nameEn: "South Terminal", lat: 32.0 },
  { id: "2", code: "50002", name: "השוק/האלון", nameEn: "Market/Oak", lat: 32.005 },
  { id: "3", code: "50003", name: "בית הספר", nameEn: "School", lat: 32.01 },
  { id: "4", code: "50004", name: "המוזאון", nameEn: "Museum", lat: 32.015 },
  { id: "5", code: "50005", name: "הספרייה", nameEn: "Library", lat: 32.02 },
  { id: "6", code: "50006", name: "הפארק", nameEn: "Park", lat: 32.025 },
  { id: "7", code: "50007", name: "בית החולים", nameEn: "Hospital", lat: 32.03 },
  { id: "8", code: "50008", name: "האצטדיון", nameEn: "Stadium", lat: 32.035 },
  { id: "9", code: "50009", name: "הנמל", nameEn: "Harbor", lat: 32.04 },
  { id: "10", code: "50010", name: "המגדלור", nameEn: "Lighthouse", lat: 32.045 },
  { id: "11", code: "50011", name: "החוף", nameEn: "Beach", lat: 32.05 },
  { id: "12", code: "50012", name: "מסוף הצפון", nameEn: "North Terminal", lat: 32.055 },
  { id: "13", code: "50013", name: "תחנת מוניות הכיכר", nameEn: "Square Taxi Station", lat: 32.06 },
  { id: "14", code: "50014", name: "תחנת מוניות הגשר", nameEn: "Bridge Taxi Station", lat: 32.065 },
];

/** Where the tests' reader waits, and a stop with one bus a day. */
export const LIBRARY = "50005";
export const HARBOR = "50009";
/** Before the library, on both lines. */
export const MUSEUM = "50004";
/** Where line 22 ends, and a rider changes to line 10. */
export const HOSPITAL = "50007";
/** Farther up the street, on line 10 only. */
export const LIGHTHOUSE = "50010";

/** The whole street, every 15 minutes. At the library at :12, :27, :42 and :57. */
export const LINE_10: CityLine = {
  ref: "1010",
  number: "10",
  operator: "5",
  stops: [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11],
  runs: { first: 6 * 60, last: 22 * 60, every: 15 },
};
/** From the school to the hospital, every 20 minutes. At the library at :06, :26 and :46. */
export const LINE_22: CityLine = {
  ref: "1022",
  number: "22",
  operator: "15",
  stops: [2, 3, 4, 5, 6],
  runs: { first: 6 * 60, last: 22 * 60, every: 20 },
};
/** From the harbor to the north terminal, once a day, at 14:00. */
export const LINE_30: CityLine = {
  ref: "1030",
  number: "30",
  operator: "15",
  stops: [8, 9, 11],
  runs: { first: 14 * 60, last: 14 * 60, every: 60 },
};
/** A share taxi between its two stations, every hour. Its operator has no English name, like the real ones. */
export const TAXI_16: CityLine = {
  ref: "1016",
  number: "16",
  operator: "97",
  routeType: 8,
  stops: [12, 13],
  runs: { first: 7 * 60, last: 16 * 60, every: 60 },
};
const LINES = [LINE_10, LINE_22, LINE_30, TAXI_16];

/** "HH:MM:SS" of minutes since midnight, as GTFS writes it. */
function gtfsTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;
}

/** The first and last stop of a line. */
function endsOf(line: CityLine): [CityStop, CityStop] {
  return [STOPS[line.stops[0]], STOPS[line.stops[line.stops.length - 1]]];
}

/** Departures of a line from its first stop, in minutes since midnight. */
function departuresOf(line: CityLine): number[] {
  const { runs } = line;
  const count = Math.floor((runs.last - runs.first) / runs.every) + 1;
  return Array.from({ length: count }, (_unused, index) => runs.first + index * runs.every);
}

/** The rows of trips.txt for a line. */
function tripRows(line: CityLine): string[] {
  return departuresOf(line).map((start) => `${line.ref},1,${line.ref}-${start},,0,1`);
}

/** The rows of stop_times.txt for a line: nobody gets off at its first stop, or on at its last. */
function stopTimeRows(line: CityLine): string[] {
  return departuresOf(line).flatMap((start) =>
    line.stops.map((stop, index) => {
      const time = gtfsTime(start + index * MINUTES_BETWEEN_STOPS);
      const isLast = index === line.stops.length - 1;
      return `${line.ref}-${start},${time},${time},${STOPS[stop].id},${index + 1},${isLast ? 1 : 0},${index === 0 ? 1 : 0},0`;
    }),
  );
}

/** The row of routes.txt for a line. */
function routeRow(line: CityLine): string {
  const [from, to] = endsOf(line);
  return `${line.ref},${line.operator},${line.number},${from.name}-${CITY.name}<->${to.name}-${CITY.name}-1#,${line.ref}-1-#,${line.routeType ?? 3},`;
}

/** One table of the feed: its header, then its rows. */
function table(rows: string[]): string {
  return `\uFEFF${rows.join("\n")}\n`;
}

/** The Ministry of Transport's timetable file for the made-up city. */
export const FEED = buildZip({
  "agency.txt": table([
    "agency_id,agency_name,agency_url,agency_timezone,agency_lang,agency_phone,agency_fare_url",
    "5,דן,http://www.dan.co.il,Asia/Jerusalem,he,,",
    "15,מטרופולין,http://www.metropoline.com,Asia/Jerusalem,he,,",
    "97,אודליה מוניות בעמ,http://www.bus.gov.il,Asia/Jerusalem,he,,",
  ]),
  "routes.txt": table([
    "route_id,agency_id,route_short_name,route_long_name,route_desc,route_type,route_color",
    ...LINES.map(routeRow),
  ]),
  "stops.txt": table([
    "stop_id,stop_code,stop_name,stop_desc,stop_lat,stop_lon,location_type,parent_station,zone_id",
    ...STOPS.map(
      (stop) =>
        `${stop.id},${stop.code},${stop.name},רחוב: הראשי עיר: ${CITY.name} רציף:  קומה: ,${stop.lat},${LON},0,,`,
    ),
  ]),
  "translations.txt": table([
    "trans_id,lang,translation",
    `${CITY.name},EN,${CITY.nameEn}`,
    ...STOPS.map((stop) => `${stop.name},EN,${stop.nameEn}`),
  ]),
  "calendar.txt": table([
    "service_id,sunday,monday,tuesday,wednesday,thursday,friday,saturday,start_date,end_date",
    "1,1,1,1,1,1,1,1,20261201,20270201",
  ]),
  "trips.txt": table([
    "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id",
    ...LINES.flatMap(tripRows),
  ]),
  "stop_times.txt": table([
    "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type,shape_dist_traveled",
    ...LINES.flatMap(stopTimeRows),
  ]),
});

/** Stride's own id of each line. */
export const STRIDE_LINES: StrideSiriRoute[] = LINES.map((line) => ({
  id: Number(line.ref) + 7000,
  line_ref: Number(line.ref),
  operator_ref: Number(line.operator),
}));

/** A bus on the road, as Stride recorded it: when it was there follows from how late it is. */
export function bus({ line, start, leftStop, late }: BusProps): StrideVehicleLocation {
  const from = STOPS[line.stops[leftStop]];
  const to = STOPS[line.stops[leftStop + 1]];
  const scheduled = israelLocalToUtc({ date: TODAY, time: start });
  const minutes = (leftStop + 0.5) * MINUTES_BETWEEN_STOPS + late;
  return {
    id: 1,
    recorded_at_time: new Date(scheduled.getTime() + minutes * 60_000).toISOString(),
    lon: LON,
    lat: (from.lat + to.lat) / 2,
    bearing: 0,
    velocity: 30,
    distance_from_journey_start: 1000,
    siri_route__line_ref: Number(line.ref),
    siri_route__operator_ref: Number(line.operator),
    siri_ride__journey_ref: `${TODAY}-${line.ref}-${start}`,
    siri_ride__scheduled_start_time: scheduled.toISOString(),
    siri_ride__vehicle_ref: `${line.ref}${start.replace(":", "")}`,
  };
}

/** A time as curlbus writes it, "2026-12-16 09:15:00+02:00". */
function curlbusTime(at: Date): string {
  return toIsraelIso(at).replace("T", " ");
}

/** One visit in curlbus's answer: a bus the operator predicts at the stop, seen just now. */
function curlbusVisit({ line, eta }: ArrivalProps): Record<string, unknown> {
  const [, to] = endsOf(line);
  return {
    timestamp: curlbusTime(new Date()),
    line_id: line.ref,
    route_id: line.ref,
    direction_id: "1",
    line_name: line.number,
    operator_id: line.operator,
    destination_id: to.code,
    vehicle_ref: `${line.ref}-${eta}`,
    eta: curlbusTime(israelLocalToUtc({ date: TODAY, time: eta })),
    trip_id: `${line.ref}-${eta}`,
    status: null,
    location: { lat: "32.018", lon: String(LON) },
  };
}

/** Curlbus's answer for a stop: the buses on their way to it. */
export function curlbusAnswer({ stopCode, arrivals }: CurlbusAnswerProps): Record<string, unknown> {
  return {
    errors: null,
    timestamp: toIsraelIso(new Date()),
    visits: { [stopCode]: arrivals.map(curlbusVisit) },
  };
}
