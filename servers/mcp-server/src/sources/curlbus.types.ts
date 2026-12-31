export type CurlbusVisit = {
  producer?: string;
  timestamp?: string;
  stop_code?: string;
  line_id?: string;
  route_id?: string;
  direction_id?: string;
  line_name?: string;
  operator_id?: string;
  destination_id?: string;
  vehicle_ref?: string;
  eta?: string;
  trip_id?: string;
  status?: string | null;
  departed?: string;
  location?: { lat: string | number; lon: string | number } | null;
};

export type CurlbusResponse = {
  errors?: string[] | null;
  timestamp?: string;
  visits?: Record<string, CurlbusVisit[]> | null;
};

export type ToStopVisitProps = { stopCode: string; visit: CurlbusVisit };

export type ParseCurlbusProps = { stopCode: string; body: unknown };
