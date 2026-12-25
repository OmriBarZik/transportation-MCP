import type { Logger } from "@transit/logger";

export type StrideVehicleLocation = {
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
};

/** One row of `/siri_routes/list`: Stride's own id for a SIRI line (LineRef == GTFS route_id). */
export type StrideSiriRoute = { id: number; line_ref: number; operator_ref: number };

export type StrideQueryParams = Record<string, string | number | undefined>;

export type VehicleLocationsProps = {
  lineRef: string;
  sinceUtc: Date;
  untilUtc: Date;
  limit?: number;
};

export type StrideClientProps = { baseUrl: string; logger?: Logger };

export type ListProps = { path: string; params: StrideQueryParams; timeoutMs?: number };

export type RecentLocationsProps = {
  /** Stride's ids of the lines (`siriRouteIds`), not line refs. */
  siriRouteIds: number[];
  sinceUtc: Date;
  untilUtc: Date;
  limit?: number;
};
