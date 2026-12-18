import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { fetchJson } from "../util/http.ts";
import type {
  RideStopsQuery,
  RidesQuery,
  RoutesQuery,
  StrideQueryParams,
  StrideRide,
  StrideRideStop,
  StrideRoute,
  StrideVehicleLocation,
  VehicleLocationsQuery,
} from "./stride.types.ts";

/** Stride `/list` endpoints return a JSON array of row objects. */
function isRowList<Row>(value: unknown): value is Row[] {
  return Array.isArray(value);
}

/**
 * Client for the Open Bus Stride API by Hasadna (The Public Knowledge
 * Workshop): https://open-bus-stride-api.hasadna.org.il/docs
 *
 * Stride archives the MOT GTFS feed daily and records the MOT SIRI feed
 * (vehicle positions of every bus, every minute) into a public database. It
 * is used for planned timetables (GTFS stop_times without downloading 500MB
 * files) and for recent vehicle positions per line.
 */
export class StrideClient {
  private readonly baseUrl: string;
  private readonly logger: Logger;

  constructor(baseUrl: string, logger: Logger = silentLogger()) {
    this.baseUrl = baseUrl;
    this.logger = logger;
  }

  /** Call a Stride `/list` endpoint, dropping empty query parameters. */
  private async list<Row>(
    path: string,
    params: StrideQueryParams,
    timeoutMs = 45_000,
  ): Promise<Row[]> {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") {
        query.set(name, String(value));
      }
    }
    const url = `${this.baseUrl}${path}?${query.toString()}`;
    this.logger.debug("Stride request", { url });
    const rows = await fetchJson(url, { timeoutMs });
    if (!isRowList<Row>(rows)) {
      throw new Error(`Stride: expected a JSON array from ${path}`);
    }
    return rows;
  }

  /** Planned (GTFS) stop calls in a time window, optionally filtered by stop and/or line. */
  async rideStops(query: RideStopsQuery): Promise<StrideRideStop[]> {
    return await this.list<StrideRideStop>("/gtfs_ride_stops/list", {
      gtfs_stop__code: query.stopCode,
      gtfs_stop_ids: query.gtfsStopIds,
      gtfs_ride_ids: query.rideId,
      gtfs_stop__date_from: query.date,
      gtfs_stop__date_to: query.date,
      arrival_time_from: query.fromUtc?.toISOString(),
      arrival_time_to: query.toUtc?.toISOString(),
      gtfs_route__line_refs: query.lineRefs,
      gtfs_route__route_short_name: query.routeShortName,
      gtfs_route__operator_refs: query.operatorRefs,
      limit: query.limit ?? 1000,
      order_by: query.rideId ? "stop_sequence asc" : "arrival_time asc",
    });
  }

  /** GTFS routes valid on a date. */
  async routes(query: RoutesQuery): Promise<StrideRoute[]> {
    return await this.list<StrideRoute>("/gtfs_routes/list", {
      line_refs: query.lineRefs,
      date_from: query.date,
      date_to: query.date,
      route_short_name: query.routeShortName,
      operator_refs: query.operatorRefs,
      limit: query.limit ?? 100,
    });
  }

  /** GTFS rides (trips) of one Stride route. */
  async rides(query: RidesQuery): Promise<StrideRide[]> {
    return await this.list<StrideRide>("/gtfs_rides/list", {
      gtfs_route_id: query.gtfsRouteId,
      limit: query.limit ?? 5,
    });
  }

  /**
   * Recorded SIRI vehicle positions of a line. An explicit upper time bound
   * keeps the query on the time index (much faster).
   */
  async vehicleLocations(query: VehicleLocationsQuery): Promise<StrideVehicleLocation[]> {
    return await this.list<StrideVehicleLocation>("/siri_vehicle_locations/list", {
      siri_routes__line_ref: query.lineRef,
      recorded_at_time_from: query.sinceUtc.toISOString(),
      recorded_at_time_to: query.untilUtc.toISOString(),
      order_by: "recorded_at_time desc",
      limit: query.limit ?? 1000,
    });
  }
}
