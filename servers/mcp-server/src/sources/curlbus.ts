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

/** What a curlbus response says went wrong, or undefined when it reports no error. */
function errorText(body: CurlbusResponse): string | undefined {
  return Array.isArray(body.errors) && body.errors.length > 0
    ? body.errors.join("; ").trim()
    : undefined;
}

/** True when curlbus (or the relay) says that the stop code doesn't exist. */
function isInvalidStop(message: string): boolean {
  return /invalid stop/i.test(message);
}

/**
 * Parse a curlbus JSON response; "invalid stop" errors become `StopNotFoundError`.
 * Only a response with `visits` says what comes to the stop: without them it is
 * a failure, never a stop with no arrivals.
 */
export function parseCurlbus({ stopCode, body }: ParseCurlbusProps): StopMonitoringResult {
  if (!isCurlbusResponse(body)) {
    throw new Error("curlbus: response is not a JSON object");
  }
  const message = errorText(body);
  if (message !== undefined) {
    if (isInvalidStop(message)) {
      throw new StopNotFoundError(message);
    }
    throw new Error(`curlbus: ${message}`);
  }
  if (typeof body.visits !== "object" || body.visits === null) {
    throw new Error("curlbus: response has no visits");
  }
  const rawVisits = body.visits[stopCode] ?? Object.values(body.visits)[0] ?? [];
  return {
    stopCode,
    visits: rawVisits.map((visit) => toStopVisit({ stopCode, visit })),
    responseTime: parseTimestamp(body.timestamp) ?? new Date(),
    provider: "curlbus (MOT SIRI proxy)",
  };
}

/** The message of a failed response (non-2xx) that says the stop doesn't exist; undefined for any other failure. */
function unknownStopMessage(error: HttpError): string | undefined {
  let body: unknown;
  try {
    body = parseJson(error.body);
  } catch {
    // An HTML error page.
    return undefined;
  }
  const message = isCurlbusResponse(body) ? errorText(body) : undefined;
  return message !== undefined && isInvalidStop(message) ? message : undefined;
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

  /**
   * Live visits at one stop. The relay forwards curlbus's error JSON with its
   * non-2xx status: all it can tell us is that the stop doesn't exist. Anything
   * else (a 429, say) is a failure, so the next provider is asked.
   */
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
      const unknownStop = error instanceof HttpError ? unknownStopMessage(error) : undefined;
      if (unknownStop !== undefined) {
        throw new StopNotFoundError(unknownStop, { cause: error });
      }
      throw error;
    }
  }
}
