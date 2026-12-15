/**
 * Curlbus (https://curlbus.app, open source: github.com/elad661/curlbus) is a
 * public, key-less proxy of the Ministry of Transport SIRI Stop Monitoring
 * feed. It's the easiest way to get live arrivals without registering for a
 * MOT SIRI key.
 */
import { fetchJson, HttpError } from "../util/http.js";
import { parseTimestamp } from "../util/time.js";
import { RealtimeProvider, StopMonitoringResult, StopNotFoundError, StopVisit } from "./realtime-types.js";

interface CurlbusVisit {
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
}

interface CurlbusResponse {
  errors?: string[] | null;
  timestamp?: string;
  visits?: Record<string, CurlbusVisit[]>;
}

export function parseCurlbus(stopCode: string, body: CurlbusResponse): StopMonitoringResult {
  if (body.errors?.length) {
    const msg = body.errors.join("; ").trim();
    if (/invalid stop/i.test(msg)) throw new StopNotFoundError(msg);
    throw new Error(`curlbus: ${msg}`);
  }
  const raw = body.visits?.[stopCode] ?? Object.values(body.visits ?? {})[0] ?? [];
  const visits: StopVisit[] = raw.map((v) => {
    const lat = v.location ? Number(v.location.lat) : NaN;
    const lon = v.location ? Number(v.location.lon) : NaN;
    return {
      stopCode: v.stop_code ?? stopCode,
      lineNumber: v.line_name,
      lineRef: v.route_id ?? v.line_id,
      directionRef: v.direction_id,
      operatorRef: v.operator_id,
      destinationStopCode: v.destination_id,
      expectedArrival: parseTimestamp(v.eta),
      originAimedDeparture: parseTimestamp(v.departed),
      vehicleRef: v.vehicle_ref,
      vehicleLocation: Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0) ? { lat, lon } : undefined,
      tripRef: v.trip_id,
      recordedAt: parseTimestamp(v.timestamp),
      status: v.status ?? undefined,
    };
  });
  return {
    stopCode,
    visits,
    responseTime: parseTimestamp(body.timestamp) ?? new Date(),
    provider: "curlbus (MOT SIRI proxy)",
  };
}

export class CurlbusProvider implements RealtimeProvider {
  readonly name = "curlbus";
  constructor(private readonly baseUrl: string) {}

  async getStopVisits(stopCode: string): Promise<StopMonitoringResult> {
    if (!/^\d+$/.test(stopCode)) throw new StopNotFoundError(`Invalid stop code ${stopCode}`);
    try {
      const body = await fetchJson<CurlbusResponse>(`${this.baseUrl}/${stopCode}`, { timeoutMs: 20_000 });
      return parseCurlbus(stopCode, body);
    } catch (err) {
      if (err instanceof HttpError) {
        try {
          return parseCurlbus(stopCode, JSON.parse(err.body));
        } catch (inner) {
          if (inner instanceof StopNotFoundError) throw inner;
        }
      }
      throw err;
    }
  }
}
