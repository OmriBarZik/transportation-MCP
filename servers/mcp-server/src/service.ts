import { silentLogger } from "@transit/logger";
import { UserError, errorMessage } from "./errors.ts";
import { RealtimeService } from "./realtime.ts";
import { GtfsStatic } from "./sources/gtfs-static.ts";
import { StopNotFoundError } from "./sources/realtime-errors.ts";
import { StrideClient } from "./sources/stride.ts";
import { TtlCache } from "./util/cache.ts";
import { haversine } from "./util/geo.ts";
import {
  israelDate,
  israelLocalToUtc,
  minutesBetween,
  parseTimestamp,
  toIsraelHHMM,
  toIsraelIso,
} from "./util/time.ts";
import type { Config } from "./config.types.ts";
import type { Route, Stop, StopSearchResult } from "./sources/gtfs-static.types.ts";
import type { StopMonitoringResult, StopVisit } from "./sources/realtime.types.ts";
import type {
  StrideRide,
  StrideRideStop,
  StrideRoute,
  StrideVehicleLocation,
} from "./sources/stride.types.ts";
import type {
  ArrivalGroup,
  GetLineScheduleArgs,
  GetLineStopsArgs,
  GetLineVehiclesArgs,
  GetStopArgs,
  GetStopArrivalsArgs,
  GetStopLinesArgs,
  GetStopScheduleArgs,
  JsonObject,
  LineFilter,
  SearchLinesArgs,
  RealtimeSource,
  SearchStopsArgs,
  ServiceDependencies,
  StopSchedule,
  StopLineSummary,
  TimeWindow,
} from "./service.types.ts";

/** Remove undefined/null/empty-string fields so tool output stays compact. */
function compact<Shape extends JsonObject>(object: Shape): Shape {
  for (const key of Object.keys(object)) {
    if (object[key] === undefined || object[key] === null || object[key] === "") {
      delete object[key];
    }
  }
  return object;
}

/** "name, city" (or just name); undefined without a name. */
function withCity(name: string | undefined, city: string | undefined): string | undefined {
  if (!name) {
    return undefined;
  }
  return city ? `${name}, ${city}` : name;
}

/** Parse a comma separated line_ref list into a set. */
function parseLineFilter(line?: string, lineRef?: string): LineFilter {
  return {
    lineNumber: line?.trim() || undefined,
    lineRefs: lineRef
      ? new Set(
          lineRef
            .split(",")
            .map((ref) => ref.trim())
            .filter(Boolean),
        )
      : undefined,
  };
}

/**
 * High-level operations exposed as MCP tools. Each method returns plain
 * JSON-serialisable objects designed to be compact and self-explanatory for
 * an LLM consumer.
 */
export class TransitService {
  readonly config: Config;
  readonly gtfs: GtfsStatic;
  readonly realtime: RealtimeSource;
  readonly stride: StrideClient;
  // Stride responses are cached for 5 minutes (timetables rarely change).
  private readonly rideStopsCache = new TtlCache<StrideRideStop[]>(5 * 60_000);
  private readonly routesCache = new TtlCache<StrideRoute[]>(5 * 60_000);
  private readonly ridesCache = new TtlCache<StrideRide[]>(5 * 60_000);
  private readonly vehiclesCache = new TtlCache<StrideVehicleLocation[]>(5 * 60_000);

  constructor(config: Config, dependencies: ServiceDependencies = {}) {
    this.config = config;
    const logger = dependencies.logger ?? silentLogger();
    this.gtfs =
      dependencies.gtfs ??
      new GtfsStatic(
        { url: config.gtfsUrl, maxAgeHours: config.gtfsMaxAgeHours },
        logger.child("gtfs"),
      );
    this.realtime = dependencies.realtime ?? new RealtimeService(config, logger.child("realtime"));
    this.stride = dependencies.stride ?? new StrideClient(config.strideUrl, logger.child("stride"));
  }

  /** Tool-facing representation of a stop. */
  formatStop(stop: Stop | StopSearchResult): JsonObject {
    return compact({
      stop_code: stop.code,
      name: stop.name,
      name_en: stop.nameEn,
      city: stop.city,
      city_en: stop.cityEn,
      street: stop.street,
      platform: stop.platform,
      floor: stop.floor,
      lat: stop.lat,
      lon: stop.lon,
      is_station: stop.locationType === 1 ? true : undefined,
      distance_m: (stop as StopSearchResult).distanceMeters,
    });
  }

  /** Tool-facing representation of a line (route). */
  formatRoute(route: Route): JsonObject {
    const alternative =
      route.alternative && route.alternative !== "#" && route.alternative !== "0"
        ? route.alternative
        : undefined;
    return compact({
      line_ref: route.id,
      line_number: route.shortName,
      mode: route.mode,
      operator: this.gtfs.agencyName(route.agencyId),
      operator_id: route.agencyId,
      from: withCity(route.originName, route.originCity),
      to: withCity(route.destinationName, route.destinationCity),
      to_en: this.englishPlace(route.destinationName, route.destinationCity),
      direction: route.direction,
      alternative,
      makat: route.makat,
      long_name: route.originName ? undefined : route.longName,
    });
  }

  /** English "name, city" from the GTFS translations table. */
  private englishPlace(name?: string, city?: string): string | undefined {
    return withCity(this.gtfs.translate(name), this.gtfs.translate(city));
  }

  /** Stop by code, or a `UserError` that tells the model how to find a valid one. */
  private requireStop(code: string): Stop {
    const stop = this.gtfs.getStop(code);
    if (!stop) {
      throw new UserError(
        `Stop code ${code} was not found in the current MOT GTFS feed. Use search_stops to find the right stop code (the number on the stop sign).`,
      );
    }
    return stop;
  }

  /** search_stops */
  async searchStops(args: SearchStopsArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    if (!args.query && !args.city && (args.lat === undefined || args.lon === undefined)) {
      throw new UserError("Provide at least one of: query, city, or lat+lon.");
    }
    const results = this.gtfs.searchStops({
      query: args.query,
      city: args.city,
      lat: args.lat,
      lon: args.lon,
      radiusMeters: args.radius_m,
      limit: args.limit ?? 15,
    });
    return {
      count: results.length,
      stops: results.map((stop) => this.formatStop(stop)),
      hint: results.length
        ? "Use stop_code with get_stop_arrivals (live) or get_stop_schedule (planned). Opposite sides of a street are separate stops with different codes."
        : "No stops matched. Try fewer words, the Hebrew name, a city filter, or lat/lon.",
    };
  }

  /** get_stop */
  async getStop(args: GetStopArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const stop = this.requireStop(args.stop_code);
    const nearby = this.gtfs
      .searchStops({ lat: stop.lat, lon: stop.lon, radiusMeters: 150, limit: 12 })
      .filter((candidate) => candidate.code !== stop.code)
      .map((candidate) =>
        compact({
          stop_code: candidate.code,
          name: candidate.name,
          distance_m: candidate.distanceMeters,
        }),
      );
    const output: JsonObject = { stop: this.formatStop(stop), nearby_stops: nearby };
    if (args.include_lines !== false) {
      try {
        const stopLines = await this.getStopLines({ stop_code: args.stop_code, date: args.date });
        output.lines = stopLines.lines;
      } catch (error) {
        output.lines_error = errorMessage(error);
      }
    }
    return output;
  }

  /** Live visits for a stop; an unknown stop becomes a `UserError`. */
  private async fetchStopVisits(
    stopCode: string,
    maxMinutes: number,
  ): Promise<StopMonitoringResult> {
    try {
      return await this.realtime.getStopVisits(stopCode, maxMinutes);
    } catch (error) {
      if (error instanceof StopNotFoundError) {
        throw new UserError(`${error.message}. Use search_stops to find valid stop codes.`, {
          cause: error,
        });
      }
      throw error;
    }
  }

  /** get_stop_arrivals */
  async getStopArrivals(args: GetStopArrivalsArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const stop = this.gtfs.getStop(args.stop_code);
    const maxMinutes = args.max_minutes ?? 60;
    const limitPerLine = args.limit_per_line ?? 4;
    const result = await this.fetchStopVisits(args.stop_code, maxMinutes);
    const now = new Date();
    const filter = parseLineFilter(args.line, args.line_ref);
    const visits = result.visits.filter((visit) => {
      if (filter.lineNumber && visit.lineNumber !== filter.lineNumber) {
        return false;
      }
      if (filter.lineRefs && !(visit.lineRef && filter.lineRefs.has(visit.lineRef))) {
        return false;
      }
      if (!visit.expectedArrival) {
        return false;
      }
      const minutes = minutesBetween(now, visit.expectedArrival);
      return minutes >= -1 && minutes <= maxMinutes;
    });
    const ordered = visits.toSorted(
      (first, second) =>
        (first.expectedArrival?.getTime() ?? 0) - (second.expectedArrival?.getTime() ?? 0),
    );

    const groups = new Map<string, ArrivalGroup>();
    for (const visit of ordered) {
      const key =
        visit.lineRef ?? `${visit.operatorRef}:${visit.lineNumber}:${visit.destinationStopCode}`;
      let group = groups.get(key);
      if (!group) {
        group = { info: this.describeVisitLine(visit), arrivals: [] };
        groups.set(key, group);
      }
      if (group.arrivals.length < limitPerLine) {
        group.arrivals.push(this.formatVisit(visit, now, stop));
      }
    }

    const filtered = Boolean(args.line || args.line_ref);
    return compact({
      stop: stop ? this.formatStop(stop) : { stop_code: args.stop_code },
      now: toIsraelIso(now),
      source: result.provider,
      source_timestamp: toIsraelIso(result.responseTime),
      window_minutes: maxMinutes,
      filter: filtered ? compact({ line: args.line, line_ref: args.line_ref }) : undefined,
      total_arrivals: visits.length,
      lines: [...groups.values()].map((group) => ({ ...group.info, arrivals: group.arrivals })),
      note: visits.length
        ? "ETAs are live SIRI predictions from the operators' GPS. 'minutes' is time from now. Vehicles with no live tracking may be missing; compare with get_stop_schedule."
        : `No live arrivals${filtered ? " for this line" : ""} in the next ${maxMinutes} minutes. The line may not serve this stop, may not be running now, or the vehicle may not be transmitting. Check get_stop_schedule for planned times.`,
    });
  }

  /** Line-level info (number, operator, destination) for a group of arrivals. */
  private describeVisitLine(visit: StopVisit): JsonObject {
    const route = visit.lineRef ? this.gtfs.getRoute(visit.lineRef) : undefined;
    const destination = visit.destinationStopCode
      ? this.gtfs.getStop(visit.destinationStopCode)
      : undefined;
    return compact({
      line_number: visit.lineNumber ?? route?.shortName,
      line_ref: visit.lineRef,
      mode: route?.mode,
      operator: this.gtfs.agencyName(visit.operatorRef ?? route?.agencyId),
      destination: destination
        ? withCity(destination.name, destination.city)
        : withCity(route?.destinationName, route?.destinationCity),
      destination_en: destination?.nameEn
        ? withCity(destination.nameEn, destination.cityEn)
        : this.englishPlace(route?.destinationName, route?.destinationCity),
      direction: visit.directionRef,
    });
  }

  /** One arrival: minutes from now, ETA, vehicle and its distance from the stop. */
  private formatVisit(visit: StopVisit, now: Date, stop?: Stop): JsonObject {
    const expected = visit.expectedArrival ?? now;
    const straightLine =
      visit.vehicleLocation && stop
        ? Math.round(
            haversine(visit.vehicleLocation.lat, visit.vehicleLocation.lon, stop.lat, stop.lon),
          )
        : undefined;
    const hasRouteDistance = visit.distanceFromStopMeters !== undefined;
    return compact({
      minutes: Math.max(0, Math.round(minutesBetween(now, expected))),
      eta: toIsraelHHMM(expected),
      eta_iso: toIsraelIso(expected),
      planned: visit.aimedArrival ? toIsraelHHMM(visit.aimedArrival) : undefined,
      trip_departed_origin_at: visit.originAimedDeparture
        ? toIsraelHHMM(visit.originAimedDeparture)
        : undefined,
      vehicle: visit.vehicleRef,
      vehicle_location: visit.vehicleLocation,
      distance_from_stop_m: hasRouteDistance ? visit.distanceFromStopMeters : undefined,
      straight_line_distance_m: hasRouteDistance ? undefined : straightLine,
      trip_ref: visit.tripRef,
      status: visit.status,
    });
  }

  /** Resolve date / from_time / hours into a UTC window (default: from 5 minutes ago today). */
  private timeWindow(date?: string, fromTime?: string, hours?: number): TimeWindow {
    const serviceDate = date ?? israelDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
      throw new UserError("date must be YYYY-MM-DD");
    }
    let from: Date;
    if (fromTime) {
      if (!/^\d{1,2}:\d{2}$/.test(fromTime)) {
        throw new UserError("from_time must be HH:MM (Israel local time)");
      }
      from = israelLocalToUtc(serviceDate, fromTime);
    } else if (!date || serviceDate === israelDate()) {
      from = new Date(Date.now() - 5 * 60_000);
    } else {
      from = israelLocalToUtc(serviceDate, "00:00");
    }
    const to = new Date(from.getTime() + (hours ?? 2) * 3_600_000);
    return { date: serviceDate, from, to };
  }

  /** One planned stop call (departure) from Stride. */
  private formatRideStop(rideStop: StrideRideStop): JsonObject {
    const route = this.gtfs.getRoute(rideStop.gtfs_route__line_ref);
    const time = parseTimestamp(rideStop.arrival_time ?? rideStop.departure_time);
    return compact({
      time: time ? toIsraelHHMM(time) : undefined,
      time_iso: time ? toIsraelIso(time) : undefined,
      line_number: rideStop.gtfs_route__route_short_name || route?.shortName,
      line_ref: String(rideStop.gtfs_route__line_ref),
      operator:
        this.gtfs.agencyName(rideStop.gtfs_route__operator_ref) ?? rideStop.gtfs_route__agency_name,
      to: withCity(route?.destinationName, route?.destinationCity),
      stop_sequence: rideStop.stop_sequence,
      drop_off_only: rideStop.pickup_type === 1 ? true : undefined,
      boarding_only:
        rideStop.drop_off_type === 1 && rideStop.stop_sequence !== 1 ? true : undefined,
      journey_ref: rideStop.gtfs_ride__journey_ref ?? undefined,
    });
  }

  /** get_stop_schedule */
  async getStopSchedule(args: GetStopScheduleArgs): Promise<StopSchedule> {
    await this.gtfs.ensureLoaded();
    const stop = this.requireStop(args.stop_code);
    const window = this.timeWindow(args.date, args.from_time, Math.min(args.hours ?? 2, 24));
    const limit = args.limit ?? 100;
    const cacheKey = `sched:${args.stop_code}:${args.line ?? ""}:${args.line_ref ?? ""}:${window.from.toISOString()}:${window.to.toISOString()}`;
    const rows = await this.rideStopsCache.get(
      cacheKey,
      async () =>
        await this.stride.rideStops({
          stopCode: args.stop_code,
          date: window.date,
          fromUtc: window.from,
          toUtc: window.to,
          lineRefs: args.line_ref,
          routeShortName: args.line,
          limit: 3000,
        }),
    );
    const departures = rows.map((row) => this.formatRideStop(row));
    const dropOffOnly = rows.filter((row) => row.pickup_type === 1).length;
    return compact({
      stop: this.formatStop(stop),
      date: window.date,
      from: toIsraelHHMM(window.from),
      to: toIsraelHHMM(window.to),
      source: "MOT GTFS planned timetable (via Open Bus Stride)",
      count: departures.length,
      departures: departures.slice(0, limit),
      truncated: departures.length > limit ? true : undefined,
      note:
        "Planned (scheduled) times, not live. Use get_stop_arrivals for real-time ETAs." +
        (dropOffOnly
          ? ` ${dropOffOnly} entries are drop_off_only: passengers can get off but NOT board there.`
          : ""),
    });
  }

  /** Group a day of stop calls by line: trip count, first/last time, drop-off-only flag. */
  private summarizeLines(rows: StrideRideStop[]): StopLineSummary[] {
    const byLine = new Map<string, StopLineSummary>();
    for (const row of rows) {
      const time = parseTimestamp(row.arrival_time ?? row.departure_time);
      if (!time) {
        continue;
      }
      const lineRef = String(row.gtfs_route__line_ref);
      const summary = byLine.get(lineRef);
      if (!summary) {
        byLine.set(lineRef, {
          lineRef,
          shortName: row.gtfs_route__route_short_name,
          count: 1,
          first: time,
          last: time,
          dropOffOnly: row.pickup_type === 1,
        });
        continue;
      }
      summary.count++;
      if (time < summary.first) {
        summary.first = time;
      }
      if (time > summary.last) {
        summary.last = time;
      }
      if (row.pickup_type !== 1) {
        summary.dropOffOnly = false;
      }
    }
    return [...byLine.values()];
  }

  /** get_stop_lines */
  async getStopLines(args: GetStopLinesArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const stop = this.requireStop(args.stop_code);
    const date = args.date ?? israelDate();
    const from = israelLocalToUtc(date, "00:00");
    const to = israelLocalToUtc(date, "27:59");
    const rows = await this.rideStopsCache.get(
      `lines:${args.stop_code}:${date}`,
      async () =>
        await this.stride.rideStops({
          stopCode: args.stop_code,
          date,
          fromUtc: from,
          toUtc: to,
          limit: 5000,
        }),
    );
    const lines = this.summarizeLines(rows)
      .map((summary) => {
        const route = this.gtfs.getRoute(summary.lineRef);
        return compact<JsonObject>({
          ...(route
            ? this.formatRoute(route)
            : { line_ref: summary.lineRef, line_number: summary.shortName }),
          trips_today: summary.count,
          first: toIsraelHHMM(summary.first),
          last: toIsraelHHMM(summary.last),
          drop_off_only: summary.dropOffOnly || undefined,
        });
      })
      .toSorted((first, second) =>
        String(first.line_number).localeCompare(String(second.line_number), "he", {
          numeric: true,
        }),
      );
    return { stop: this.formatStop(stop), date, count: lines.length, lines };
  }

  /** search_lines */
  async searchLines(args: SearchLinesArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    if (!args.line_number && !args.text && !args.operator) {
      throw new UserError("Provide line_number, text, or operator.");
    }
    const routes = this.gtfs.searchRoutes({
      lineNumber: args.line_number,
      operator: args.operator,
      text: args.text,
      mode: args.mode,
      limit: args.limit ?? 30,
    });
    return {
      count: routes.length,
      lines: routes.map((route) => this.formatRoute(route)),
      hint: "Each direction/variant of a line is a separate line_ref. Same line number can exist in several cities with different operators — check 'from'/'to'.",
    };
  }

  /** The Stride route of a line on a date and the stops of one sample trip. */
  private async lineRide(
    lineRef: string,
    date: string,
  ): Promise<{ route: StrideRoute; stops: StrideRideStop[] }> {
    const routes = await this.routesCache.get(
      `route:${lineRef}:${date}`,
      async () => await this.stride.routes({ lineRefs: lineRef, date, limit: 1 }),
    );
    const [route] = routes;
    if (!route) {
      throw new UserError(
        `line_ref ${lineRef} has no service in the GTFS feed on ${date}. Use search_lines to get valid line_refs.`,
      );
    }
    const rides = await this.ridesCache.get(
      `rides:${route.id}`,
      async () => await this.stride.rides({ gtfsRouteId: route.id, limit: 1 }),
    );
    const [ride] = rides;
    if (!ride) {
      throw new UserError(`No trips found for line_ref ${lineRef} on ${date}.`);
    }
    const stops = await this.rideStopsCache.get(
      `ridestops:${ride.id}`,
      async () => await this.stride.rideStops({ rideId: ride.id, limit: 500 }),
    );
    return { route, stops };
  }

  /** get_line_stops */
  async getLineStops(args: GetLineStopsArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const date = args.date ?? israelDate();
    const { route: strideRoute, stops } = await this.lineRide(args.line_ref, date);
    const start = parseTimestamp(stops[0]?.departure_time ?? stops[0]?.arrival_time);
    const route = this.gtfs.getRoute(args.line_ref);
    return {
      line: route
        ? this.formatRoute(route)
        : {
            line_ref: args.line_ref,
            line_number: strideRoute.route_short_name,
            long_name: strideRoute.route_long_name,
          },
      date,
      stop_count: stops.length,
      stops: stops.map((rideStop) => {
        const time = parseTimestamp(rideStop.arrival_time ?? rideStop.departure_time);
        const localStop = this.gtfs.getStop(String(rideStop.gtfs_stop__code));
        return compact({
          seq: rideStop.stop_sequence,
          stop_code: String(rideStop.gtfs_stop__code),
          name: rideStop.gtfs_stop__name,
          name_en: localStop?.nameEn,
          city: rideStop.gtfs_stop__city,
          lat: rideStop.gtfs_stop__lat,
          lon: rideStop.gtfs_stop__lon,
          minutes_from_start: time && start ? Math.round(minutesBetween(start, time)) : undefined,
          km_from_start:
            typeof rideStop.shape_dist_traveled === "number"
              ? Math.round(rideStop.shape_dist_traveled / 100) / 10
              : undefined,
          drop_off_only: rideStop.pickup_type === 1 ? true : undefined,
          boarding_only:
            rideStop.drop_off_type === 1 && rideStop.stop_sequence !== 1 ? true : undefined,
        });
      }),
      note: "minutes_from_start is the planned travel time from the first stop (from one sample trip; varies by time of day).",
    };
  }

  /** get_line_schedule */
  async getLineSchedule(args: GetLineScheduleArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const date = args.date ?? israelDate();
    let stopCode = args.stop_code;
    if (!stopCode) {
      const { stops } = await this.lineRide(args.line_ref, date);
      const [origin] = stops;
      if (!origin) {
        throw new UserError(`No stops found for line_ref ${args.line_ref}`);
      }
      stopCode = String(origin.gtfs_stop__code);
    }
    const schedule = await this.getStopSchedule({
      stop_code: stopCode,
      line_ref: args.line_ref,
      date,
      from_time: args.from_time ?? "00:00",
      hours: args.hours ?? 28,
      limit: 300,
    });
    const route = this.gtfs.getRoute(args.line_ref);
    return compact({
      line: route ? this.formatRoute(route) : { line_ref: args.line_ref },
      date,
      at_stop: schedule.stop,
      at_origin: args.stop_code ? undefined : true,
      count: schedule.count,
      times: schedule.departures.map((departure) => departure.time),
      source: schedule.source,
    });
  }

  /** Keep only the newest position per (trip, vehicle). */
  private latestPositions(rows: StrideVehicleLocation[]): StrideVehicleLocation[] {
    const latest = new Map<string, StrideVehicleLocation>();
    for (const row of rows) {
      const key = `${row.siri_ride__journey_ref}|${row.siri_ride__vehicle_ref}`;
      const current = latest.get(key);
      if (!current || row.recorded_at_time > current.recorded_at_time) {
        latest.set(key, row);
      }
    }
    return [...latest.values()];
  }

  /** get_line_vehicles */
  async getLineVehicles(args: GetLineVehiclesArgs): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const minutesBack = Math.min(args.minutes_back ?? 20, 120);
    const now = new Date();
    const since = new Date(now.getTime() - minutesBack * 60_000);
    const rows = await this.vehiclesCache.get(
      `veh:${args.line_ref}:${minutesBack}:${Math.floor(now.getTime() / 60_000)}`,
      async () =>
        await this.stride.vehicleLocations({
          lineRef: args.line_ref,
          sinceUtc: since,
          untilUtc: new Date(now.getTime() + 60_000),
          limit: 1000,
        }),
    );
    const route = this.gtfs.getRoute(args.line_ref);
    const vehicles = this.latestPositions(rows)
      .toSorted(
        (first, second) =>
          (second.distance_from_journey_start ?? 0) - (first.distance_from_journey_start ?? 0),
      )
      .map((position) => {
        const recordedAt = parseTimestamp(position.recorded_at_time) ?? now;
        const scheduledStart = parseTimestamp(position.siri_ride__scheduled_start_time);
        return compact({
          vehicle: position.siri_ride__vehicle_ref,
          lat: position.lat,
          lon: position.lon,
          bearing: position.bearing ?? undefined,
          speed_kmh: position.velocity ?? undefined,
          km_from_trip_start:
            typeof position.distance_from_journey_start === "number"
              ? Math.round(position.distance_from_journey_start / 100) / 10
              : undefined,
          trip_scheduled_start: scheduledStart ? toIsraelHHMM(scheduledStart) : undefined,
          recorded_at: toIsraelHHMM(recordedAt),
          age_minutes: Math.round(minutesBetween(recordedAt, now)),
        });
      });
    return compact({
      line: route ? this.formatRoute(route) : { line_ref: args.line_ref },
      now: toIsraelIso(now),
      source: "MOT SIRI vehicle positions recorded by Open Bus Stride",
      count: vehicles.length,
      vehicles,
      note: "Positions are typically 2–15 minutes behind real time (archive pipeline). For live ETAs at a stop use get_stop_arrivals, which includes live vehicle positions.",
    });
  }

  /** list_operators */
  async listOperators(): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const routeCounts = new Map<string, number>();
    for (const route of this.gtfs.routes.values()) {
      routeCounts.set(route.agencyId, (routeCounts.get(route.agencyId) ?? 0) + 1);
    }
    return {
      operators: [...this.gtfs.agencies.values()].map((agency) =>
        compact({
          operator_id: agency.id,
          name: agency.name,
          name_en: agency.nameEn,
          url: agency.url,
          phone: agency.phone,
          routes: routeCounts.get(agency.id) ?? 0,
        }),
      ),
    };
  }

  /** get_data_sources_status */
  async dataSourcesStatus(): Promise<JsonObject> {
    let gtfsInfo: JsonObject;
    try {
      await this.gtfs.ensureLoaded();
      gtfsInfo = compact({
        ok: true,
        feed_published: this.gtfs.feedDate ? toIsraelIso(this.gtfs.feedDate) : undefined,
        loaded_at: this.gtfs.loadedAt ? toIsraelIso(this.gtfs.loadedAt) : undefined,
        stops: this.gtfs.stops.length,
        routes: this.gtfs.routes.size,
        operators: this.gtfs.agencies.size,
      });
    } catch (error) {
      gtfsInfo = { ok: false, error: errorMessage(error) };
    }
    return {
      now: toIsraelIso(new Date()),
      static_gtfs: { url: this.config.gtfsUrl, ...gtfsInfo },
      realtime: {
        mode: this.config.realtimeProvider,
        providers_in_order: this.realtime.providerNames,
        mot_siri_key_configured: Boolean(this.config.motSiriKey),
        curlbus_relay_url: this.config.curlbusRelayUrl,
      },
      timetables_and_vehicle_history: { stride_url: this.config.strideUrl },
    };
  }
}
