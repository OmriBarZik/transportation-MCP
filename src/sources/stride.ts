/**
 * Client for the Open Bus Stride API by "HaSadna" (The Public Knowledge
 * Workshop): https://open-bus-stride-api.hasadna.org.il/docs
 *
 * Stride archives the MOT GTFS feed daily and records the MOT SIRI feed
 * (vehicle positions of every bus, every minute) into a public database. We
 * use it for:
 *   - planned timetables (GTFS stop_times) without downloading 500MB files
 *   - recent vehicle positions per line (SIRI, typically a few minutes behind real time)
 */
import { fetchJson } from "../util/http.js";

export interface StrideRideStop {
  id: number;
  gtfs_stop_id: number;
  gtfs_ride_id: number;
  arrival_time: string | null;
  departure_time: string | null;
  stop_sequence: number;
  pickup_type: number | null;
  drop_off_type: number | null;
  shape_dist_traveled: number | null;
  gtfs_ride__journey_ref: string | null;
  gtfs_stop__code: number;
  gtfs_stop__lat: number;
  gtfs_stop__lon: number;
  gtfs_stop__name: string;
  gtfs_stop__city: string;
  gtfs_route__line_ref: number;
  gtfs_route__operator_ref: number;
  gtfs_route__route_short_name: string;
  gtfs_route__route_long_name: string;
  gtfs_route__route_mkt: string;
  gtfs_route__route_direction: string;
  gtfs_route__route_alternative: string;
  gtfs_route__agency_name: string;
  gtfs_route__route_type: string;
}

export interface StrideRoute {
  id: number;
  date: string;
  line_ref: number;
  operator_ref: number;
  route_short_name: string;
  route_long_name: string;
  route_mkt: string;
  route_direction: string;
  route_alternative: string;
  agency_name: string;
  route_type: string;
}

export interface StrideRide {
  id: number;
  gtfs_route_id: number;
  journey_ref: string;
  start_time: string | null;
  end_time: string | null;
}

export interface StrideVehicleLocation {
  id: number;
  recorded_at_time: string;
  lon: number;
  lat: number;
  bearing: number | null;
  velocity: number | null;
  distance_from_journey_start: number | null;
  siri_route__line_ref: number;
  siri_route__operator_ref: number;
  siri_ride__journey_ref: string;
  siri_ride__scheduled_start_time: string | null;
  siri_ride__vehicle_ref: string;
}

type Params = Record<string, string | number | undefined>;

export class StrideClient {
  constructor(private readonly baseUrl: string) {}

  private async list<T>(path: string, params: Params, timeoutMs = 45_000): Promise<T[]> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    if (process.env.STRIDE_DEBUG) console.error(`${this.baseUrl}${path}?${qs}`);
    return fetchJson<T[]>(`${this.baseUrl}${path}?${qs}`, { timeoutMs });
  }

  /** Planned (GTFS) stop calls in a time window, optionally filtered by stop and/or line. */
  rideStops(p: {
    stopCode?: string;
    gtfsStopIds?: string;
    rideId?: number;
    date?: string;
    fromUtc?: Date;
    toUtc?: Date;
    lineRefs?: string;
    routeShortName?: string;
    operatorRefs?: string;
    limit?: number;
  }): Promise<StrideRideStop[]> {
    return this.list<StrideRideStop>("/gtfs_ride_stops/list", {
      gtfs_stop__code: p.stopCode,
      gtfs_stop_ids: p.gtfsStopIds,
      gtfs_ride_ids: p.rideId,
      gtfs_stop__date_from: p.date,
      gtfs_stop__date_to: p.date,
      arrival_time_from: p.fromUtc?.toISOString(),
      arrival_time_to: p.toUtc?.toISOString(),
      gtfs_route__line_refs: p.lineRefs,
      gtfs_route__route_short_name: p.routeShortName,
      gtfs_route__operator_refs: p.operatorRefs,
      limit: p.limit ?? 1000,
      order_by: p.rideId ? "stop_sequence asc" : "arrival_time asc",
    });
  }

  routes(p: { lineRefs?: string; date: string; routeShortName?: string; operatorRefs?: string; limit?: number }): Promise<StrideRoute[]> {
    return this.list<StrideRoute>("/gtfs_routes/list", {
      line_refs: p.lineRefs,
      date_from: p.date,
      date_to: p.date,
      route_short_name: p.routeShortName,
      operator_refs: p.operatorRefs,
      limit: p.limit ?? 100,
    });
  }

  rides(p: { gtfsRouteId: number; limit?: number }): Promise<StrideRide[]> {
    return this.list<StrideRide>("/gtfs_rides/list", { gtfs_route_id: p.gtfsRouteId, limit: p.limit ?? 5 });
  }

  vehicleLocations(p: { lineRef: string; sinceUtc: Date; untilUtc: Date; limit?: number }): Promise<StrideVehicleLocation[]> {
    // An explicit upper bound keeps the query on the time index (much faster).
    return this.list<StrideVehicleLocation>("/siri_vehicle_locations/list", {
      siri_routes__line_ref: p.lineRef,
      recorded_at_time_from: p.sinceUtc.toISOString(),
      recorded_at_time_to: p.untilUtc.toISOString(),
      order_by: "recorded_at_time desc",
      limit: p.limit ?? 1000,
    });
  }
}
