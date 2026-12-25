import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { fetchJson } from "../util/http.ts";
import type {
  StrideVehicleLocation,
  VehicleLocationsProps,
  StrideClientProps,
  ListProps,
  RecentLocationsProps,
  StrideSiriRoute,
} from "./stride.types.ts";

/** Short timeout for the live fallback: a person is waiting for the answer. */
const LIVE_TIMEOUT_MS = 15_000;

/** True when a `/siri_routes/list` row has the fields the live fallback uses. */
function isSiriRoute(row: unknown): row is StrideSiriRoute {
  return (
    typeof row === "object" &&
    row !== null &&
    "id" in row &&
    "line_ref" in row &&
    typeof row.id === "number" &&
    typeof row.line_ref === "number"
  );
}

/** Stride `/list` endpoints return a JSON array of row objects. */
function isRowList<Row>(value: unknown): value is Row[] {
  return Array.isArray(value);
}

/**
 * Client for the Open Bus Stride API by Hasadna (The Public Knowledge
 * Workshop): https://open-bus-stride-api.hasadna.org.il/docs
 *
 * Stride records the MOT SIRI feed (vehicle positions of every bus, every
 * minute) into a public database. It is used for recent vehicle positions per
 * line. Planned timetables come from the MOT GTFS feed itself (GtfsTimetable):
 * Stride only has them for past days.
 */
export class StrideClient {
  private readonly baseUrl: string;
  private readonly logger: Logger;

  constructor({ baseUrl, logger = silentLogger() }: StrideClientProps) {
    this.baseUrl = baseUrl;
    this.logger = logger;
  }

  /** Call a Stride `/list` endpoint, dropping empty query parameters. */
  private async list<Row>({ path, params, timeoutMs = 45_000 }: ListProps): Promise<Row[]> {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") {
        query.set(name, String(value));
      }
    }
    const url = `${this.baseUrl}${path}?${query.toString()}`;
    this.logger.debug("Stride request", { url });
    // `path` is always one of the fixed endpoint paths below, never built from input.
    const rows = await fetchJson({
      url,
      timeoutMs,
      upstream: { service: "stride", endpoint: path },
    });
    if (!isRowList<Row>(rows)) {
      throw new Error(`Stride: expected a JSON array from ${path}`);
    }
    return rows;
  }

  /**
   * Recorded SIRI vehicle positions of a line. An explicit upper time bound
   * keeps the query on the time index (much faster).
   */
  async vehicleLocations(query: VehicleLocationsProps): Promise<StrideVehicleLocation[]> {
    return await this.list<StrideVehicleLocation>({
      path: "/siri_vehicle_locations/list",
      params: {
        siri_routes__line_ref: query.lineRef,
        recorded_at_time_from: query.sinceUtc.toISOString(),
        recorded_at_time_to: query.untilUtc.toISOString(),
        order_by: "recorded_at_time desc",
        limit: query.limit ?? 1000,
      },
    });
  }

  /** Stride's ids of SIRI lines, by line ref (one call for all of them). */
  async siriRoutes(lineRefs: string[]): Promise<StrideSiriRoute[]> {
    if (lineRefs.length === 0) {
      return [];
    }
    const rows = await this.list<unknown>({
      path: "/siri_routes/list",
      params: { line_refs: lineRefs.join(","), limit: Math.max(100, lineRefs.length * 2) },
      timeoutMs: LIVE_TIMEOUT_MS,
    });
    return rows.filter(isSiriRoute);
  }

  /**
   * The newest recorded positions of every vehicle on these lines, newest
   * first: one call for every line that serves a stop.
   */
  async recentLocations(query: RecentLocationsProps): Promise<StrideVehicleLocation[]> {
    if (query.siriRouteIds.length === 0) {
      return [];
    }
    return await this.list<StrideVehicleLocation>({
      path: "/siri_vehicle_locations/list",
      params: {
        siri_routes__ids: query.siriRouteIds.join(","),
        recorded_at_time_from: query.sinceUtc.toISOString(),
        recorded_at_time_to: query.untilUtc.toISOString(),
        order_by: "recorded_at_time desc",
        limit: query.limit ?? 2000,
      },
      timeoutMs: LIVE_TIMEOUT_MS,
    });
  }
}
