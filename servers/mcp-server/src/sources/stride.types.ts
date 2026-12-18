export type StrideRideStop = {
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
};

export type StrideRoute = {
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
};

export type StrideRide = {
  id: number;
  gtfs_route_id: number;
  journey_ref: string;
  start_time: string | null;
  end_time: string | null;
};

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

export type RideStopsQuery = {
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
};

export type RoutesQuery = {
  lineRefs?: string;
  date: string;
  routeShortName?: string;
  operatorRefs?: string;
  limit?: number;
};

export type RidesQuery = { gtfsRouteId: number; limit?: number };

export type VehicleLocationsQuery = {
  lineRef: string;
  sinceUtc: Date;
  untilUtc: Date;
  limit?: number;
};
