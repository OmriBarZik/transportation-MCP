import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { fetchJson } from "../util/http.ts";
import type {
  StrideVehicleLocation,
  VehicleLocationsQuery,
  StrideClientOptions,
  StrideListOptions,
} from "./stride.types.ts";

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

  constructor({ baseUrl, logger = silentLogger() }: StrideClientOptions) {
    this.baseUrl = baseUrl;
    this.logger = logger;
  }

  /** Call a Stride `/list` endpoint, dropping empty query parameters. */
  private async list<Row>({ path, params, timeoutMs = 45_000 }: StrideListOptions): Promise<Row[]> {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") {
        query.set(name, String(value));
      }
    }
    const url = `${this.baseUrl}${path}?${query.toString()}`;
    this.logger.debug("Stride request", { url });
    const rows = await fetchJson({ url, timeoutMs });
    if (!isRowList<Row>(rows)) {
      throw new Error(`Stride: expected a JSON array from ${path}`);
    }
    return rows;
  }

  /**
   * Recorded SIRI vehicle positions of a line. An explicit upper time bound
   * keeps the query on the time index (much faster).
   */
  async vehicleLocations(query: VehicleLocationsQuery): Promise<StrideVehicleLocation[]> {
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
}
