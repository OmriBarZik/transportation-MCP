import { fetchJson, HttpError, parseJson } from "../util/http.ts";
import { parseTimestamp } from "../util/time.ts";
import { StopNotFoundError } from "./realtime-errors.ts";
import type { CurlbusResponse, ToStopVisitProps, ParseCurlbusProps } from "./curlbus.types.ts";
import type {
  RealtimeProvider,
  StopMonitoringResult,
  StopVisit,
  GetStopVisitsProps,
} from "./realtime.types.ts";

/** Convert one curlbus visit to the provider-neutral `StopVisit`. */
function toStopVisit({ stopCode, visit }: ToStopVisitProps): StopVisit {
  const lat = visit.location ? Number(visit.location.lat) : Number.NaN;
  const lon = visit.location ? Number(visit.location.lon) : Number.NaN;
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0);
  return {
    stopCode: visit.stop_code ?? stopCode,
    lineNumber: visit.line_name,
    lineRef: visit.route_id ?? visit.line_id,
    directionRef: visit.direction_id,
    operatorRef: visit.operator_id,
    destinationStopCode: visit.destination_id,
    expectedArrival: parseTimestamp(visit.eta),
    originAimedDeparture: parseTimestamp(visit.departed),
    vehicleRef: visit.vehicle_ref,
    vehicleLocation: hasLocation ? { lat, lon } : undefined,
    tripRef: visit.trip_id,
    recordedAt: parseTimestamp(visit.timestamp),
    status: visit.status ?? undefined,
  };
}

/** Minimal shape check of a curlbus response (an object; every field is optional). */
function isCurlbusResponse(value: unknown): value is CurlbusResponse {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse a curlbus JSON response; "invalid stop" errors become `StopNotFoundError`. */
export function parseCurlbus({ stopCode, body }: ParseCurlbusProps): StopMonitoringResult {
  if (!isCurlbusResponse(body)) {
    throw new Error("curlbus: response is not a JSON object");
  }
  if (body.errors?.length) {
    const message = body.errors.join("; ").trim();
    if (/invalid stop/i.test(message)) {
      throw new StopNotFoundError(message);
    }
    throw new Error(`curlbus: ${message}`);
  }
  const rawVisits = body.visits?.[stopCode] ?? Object.values(body.visits ?? {})[0] ?? [];
  return {
    stopCode,
    visits: rawVisits.map((visit) => toStopVisit({ stopCode, visit })),
    responseTime: parseTimestamp(body.timestamp) ?? new Date(),
    provider: "curlbus (MOT SIRI proxy)",
  };
}

/**
 * Real-time provider backed by curlbus (https://curlbus.app, open source:
 * github.com/elad661/curlbus), a public, key-less proxy of the Ministry of
 * Transport SIRI Stop Monitoring feed. The MCP server never talks to curlbus
 * itself: it calls the separate curlbus-relay server (servers/curlbus-relay),
 * which owns the upstream connection and its cache, and returns curlbus's
 * JSON (and status code) unchanged.
 */
export class CurlbusProvider implements RealtimeProvider {
  readonly name = "curlbus";
  private readonly relayUrl: string;

  constructor(relayUrl: string) {
    this.relayUrl = relayUrl;
  }

  /** Live visits at one stop. The relay forwards curlbus's error JSON with its non-2xx status. */
  async getStopVisits({ stopCode }: GetStopVisitsProps): Promise<StopMonitoringResult> {
    if (!/^\d+$/.test(stopCode)) {
      throw new StopNotFoundError(`Invalid stop code ${stopCode}`);
    }
    try {
      const body = await fetchJson({
        url: `${this.relayUrl}/stops/${stopCode}`,
        timeoutMs: 20_000,
        upstream: { service: "curlbus-relay", endpoint: "/stops/:code" },
      });
      return parseCurlbus({ stopCode, body });
    } catch (error) {
      if (error instanceof HttpError) {
        try {
          return parseCurlbus({ stopCode, body: parseJson(error.body) });
        } catch (parseError) {
          if (parseError instanceof StopNotFoundError) {
            throw parseError;
          }
        }
      }
      throw error;
    }
  }
}
