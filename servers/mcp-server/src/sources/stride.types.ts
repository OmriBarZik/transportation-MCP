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

export type StrideQueryParams = Record<string, string | number | undefined>;

export type VehicleLocationsQuery = {
  lineRef: string;
  sinceUtc: Date;
  untilUtc: Date;
  limit?: number;
};

export type StrideClientOptions = { baseUrl: string; logger?: Logger };

export type StrideListOptions = { path: string; params: StrideQueryParams; timeoutMs?: number };
