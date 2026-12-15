/**
 * High-level operations exposed as MCP tools. Each method returns plain
 * JSON-serialisable objects designed to be compact and self-explanatory for
 * an LLM consumer.
 */
import { Config } from "./config.js";
import { GtfsStatic, Route, Stop, StopSearchResult } from "./sources/gtfs-static.js";
import { RealtimeService } from "./realtime.js";
import { StopNotFoundError, StopVisit } from "./sources/realtime-types.js";
import { StrideClient, StrideRideStop } from "./sources/stride.js";
import { TtlCache } from "./util/cache.js";
import { haversine } from "./util/geo.js";
import {
  israelDate,
  israelLocalToUtc,
  minutesBetween,
  toIsraelHHMM,
  toIsraelIso,
  parseTimestamp,
} from "./util/time.js";

export class UserError extends Error {}

const clean = <T extends Record<string, unknown>>(o: T): T => {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || o[k] === "") delete o[k];
  return o;
};

export class TransitService {
  readonly gtfs: GtfsStatic;
  readonly realtime: RealtimeService;
  readonly stride: StrideClient;
  private readonly strideCache = new TtlCache<unknown>(5 * 60_000);

  constructor(readonly cfg: Config, private readonly log: (m: string) => void = () => {}, deps?: {
    gtfs?: GtfsStatic; realtime?: RealtimeService; stride?: StrideClient;
  }) {
    this.gtfs = deps?.gtfs ?? new GtfsStatic({ url: cfg.gtfsUrl, cacheDir: cfg.cacheDir, maxAgeHours: cfg.gtfsMaxAgeHours }, log);
    this.realtime = deps?.realtime ?? new RealtimeService(cfg, log);
    this.stride = deps?.stride ?? new StrideClient(cfg.strideUrl);
  }

  private cachedStride<T>(key: string, fn: () => Promise<T>): Promise<T> {
    return this.strideCache.get(key, fn) as Promise<T>;
  }

  // ---------------------------------------------------------------- format

  formatStop(s: Stop | StopSearchResult): Record<string, unknown> {
    return clean({
      stop_code: s.code,
      name: s.name,
      name_en: s.nameEn,
      city: s.city,
      city_en: s.cityEn,
      street: s.street,
      platform: s.platform,
      floor: s.floor,
      lat: s.lat,
      lon: s.lon,
      is_station: s.locationType === 1 ? true : undefined,
      distance_m: (s as StopSearchResult).distanceMeters,
    });
  }

  formatRoute(r: Route): Record<string, unknown> {
    return clean({
      line_ref: r.id,
      line_number: r.shortName,
      mode: r.mode,
      operator: this.gtfs.agencyName(r.agencyId),
      operator_id: r.agencyId,
      from: r.originName ? `${r.originName}${r.originCity ? `, ${r.originCity}` : ""}` : undefined,
      to: r.destinationName ? `${r.destinationName}${r.destinationCity ? `, ${r.destinationCity}` : ""}` : undefined,
      to_en: this.joinEn(r.destinationName, r.destinationCity),
      direction: r.direction,
      alternative: r.alternative && r.alternative !== "#" && r.alternative !== "0" ? r.alternative : undefined,
      makat: r.makat,
      long_name: r.originName ? undefined : r.longName,
    });
  }

  private joinEn(name?: string, city?: string): string | undefined {
    const n = this.gtfs.translate(name);
    if (!n) return undefined;
    const c = this.gtfs.translate(city);
    return c ? `${n}, ${c}` : n;
  }

  private requireStop(code: string): Stop {
    const s = this.gtfs.getStop(code);
    if (!s) {
      throw new UserError(
        `Stop code ${code} was not found in the current MOT GTFS feed. Use search_stops to find the right stop code (the number on the stop sign).`,
      );
    }
    return s;
  }

  private resolveLineFilter(line?: string, lineRef?: string): { lineNumber?: string; lineRefs?: Set<string> } {
    return {
      lineNumber: line?.trim() || undefined,
      lineRefs: lineRef ? new Set(lineRef.split(",").map((x) => x.trim()).filter(Boolean)) : undefined,
    };
  }

  // ---------------------------------------------------------------- tools

  async searchStops(a: { query?: string; city?: string; lat?: number; lon?: number; radius_m?: number; limit?: number }) {
    await this.gtfs.ensureLoaded();
    if (!a.query && !a.city && (a.lat === undefined || a.lon === undefined)) {
      throw new UserError("Provide at least one of: query, city, or lat+lon.");
    }
    const res = this.gtfs.searchStops({
      query: a.query,
      city: a.city,
      lat: a.lat,
      lon: a.lon,
      radiusMeters: a.radius_m,
      limit: a.limit ?? 15,
    });
    return {
      count: res.length,
      stops: res.map((s) => this.formatStop(s)),
      hint: res.length
        ? "Use stop_code with get_stop_arrivals (live) or get_stop_schedule (planned). Opposite sides of a street are separate stops with different codes."
        : "No stops matched. Try fewer words, the Hebrew name, a city filter, or lat/lon.",
    };
  }

  async getStop(a: { stop_code: string; include_lines?: boolean; date?: string }) {
    await this.gtfs.ensureLoaded();
    const s = this.requireStop(a.stop_code);
    const nearby = this.gtfs
      .searchStops({ lat: s.lat, lon: s.lon, radiusMeters: 150, limit: 12 })
      .filter((x) => x.code !== s.code)
      .map((x) => clean({ stop_code: x.code, name: x.name, distance_m: x.distanceMeters }));
    const out: Record<string, unknown> = { stop: this.formatStop(s), nearby_stops: nearby };
    if (a.include_lines !== false) {
      try {
        out.lines = (await this.getStopLines({ stop_code: a.stop_code, date: a.date })).lines;
      } catch (err) {
        out.lines_error = (err as Error).message;
      }
    }
    return out;
  }

  async getStopArrivals(a: { stop_code: string; line?: string; line_ref?: string; max_minutes?: number; limit_per_line?: number }) {
    await this.gtfs.ensureLoaded();
    const stop = this.gtfs.getStop(a.stop_code);
    const maxMinutes = a.max_minutes ?? 60;
    let result;
    try {
      result = await this.realtime.getStopVisits(a.stop_code, maxMinutes);
    } catch (err) {
      if (err instanceof StopNotFoundError) throw new UserError(`${err.message}. Use search_stops to find valid stop codes.`);
      throw err;
    }
    const now = new Date();
    const f = this.resolveLineFilter(a.line, a.line_ref);
    const visits = result.visits.filter((v) => {
      if (f.lineNumber && v.lineNumber !== f.lineNumber) return false;
      if (f.lineRefs && !(v.lineRef && f.lineRefs.has(v.lineRef))) return false;
      if (!v.expectedArrival) return false;
      const m = minutesBetween(now, v.expectedArrival);
      return m >= -1 && m <= maxMinutes;
    });
    visits.sort((x, y) => x.expectedArrival!.getTime() - y.expectedArrival!.getTime());

    const groups = new Map<string, { info: Record<string, unknown>; arrivals: Record<string, unknown>[] }>();
    for (const v of visits) {
      const key = v.lineRef ?? `${v.operatorRef}:${v.lineNumber}:${v.destinationStopCode}`;
      let g = groups.get(key);
      if (!g) {
        g = { info: this.describeVisitLine(v), arrivals: [] };
        groups.set(key, g);
      }
      if (g.arrivals.length < (a.limit_per_line ?? 4)) g.arrivals.push(this.formatVisit(v, now, stop));
    }

    const lines = [...groups.values()].map((g) => ({ ...g.info, arrivals: g.arrivals }));
    return clean({
      stop: stop ? this.formatStop(stop) : { stop_code: a.stop_code },
      now: toIsraelIso(now),
      source: result.provider,
      source_timestamp: toIsraelIso(result.responseTime),
      window_minutes: maxMinutes,
      filter: a.line || a.line_ref ? clean({ line: a.line, line_ref: a.line_ref }) : undefined,
      total_arrivals: visits.length,
      lines,
      note: visits.length
        ? "ETAs are live SIRI predictions from the operators' GPS. 'minutes' is time from now. Vehicles with no live tracking may be missing; compare with get_stop_schedule."
        : `No live arrivals${a.line || a.line_ref ? " for this line" : ""} in the next ${maxMinutes} minutes. The line may not serve this stop, may not be running now, or the vehicle may not be transmitting. Check get_stop_schedule for planned times.`,
    });
  }

  private describeVisitLine(v: StopVisit): Record<string, unknown> {
    const r = v.lineRef ? this.gtfs.getRoute(v.lineRef) : undefined;
    const dest = v.destinationStopCode ? this.gtfs.getStop(v.destinationStopCode) : undefined;
    return clean({
      line_number: v.lineNumber ?? r?.shortName,
      line_ref: v.lineRef,
      mode: r?.mode,
      operator: this.gtfs.agencyName(v.operatorRef ?? r?.agencyId),
      destination: dest
        ? `${dest.name}${dest.city ? `, ${dest.city}` : ""}`
        : r?.destinationName
          ? `${r.destinationName}${r.destinationCity ? `, ${r.destinationCity}` : ""}`
          : undefined,
      destination_en: dest?.nameEn ? `${dest.nameEn}${dest.cityEn ? `, ${dest.cityEn}` : ""}` : this.joinEn(r?.destinationName, r?.destinationCity),
      direction: v.directionRef,
    });
  }

  private formatVisit(v: StopVisit, now: Date, stop?: Stop): Record<string, unknown> {
    const distance =
      v.distanceFromStopMeters ??
      (v.vehicleLocation && stop ? Math.round(haversine(v.vehicleLocation.lat, v.vehicleLocation.lon, stop.lat, stop.lon)) : undefined);
    return clean({
      minutes: Math.max(0, Math.round(minutesBetween(now, v.expectedArrival!))),
      eta: toIsraelHHMM(v.expectedArrival!),
      eta_iso: toIsraelIso(v.expectedArrival!),
      planned: v.aimedArrival ? toIsraelHHMM(v.aimedArrival) : undefined,
      trip_departed_origin_at: v.originAimedDeparture ? toIsraelHHMM(v.originAimedDeparture) : undefined,
      vehicle: v.vehicleRef,
      vehicle_location: v.vehicleLocation,
      [v.distanceFromStopMeters !== undefined ? "distance_from_stop_m" : "straight_line_distance_m"]: distance,
      trip_ref: v.tripRef,
      status: v.status,
    });
  }

  private dayWindow(date: string | undefined, fromTime: string | undefined, hours: number | undefined) {
    const d = date ?? israelDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new UserError("date must be YYYY-MM-DD");
    let from: Date;
    if (fromTime) {
      if (!/^\d{1,2}:\d{2}$/.test(fromTime)) throw new UserError("from_time must be HH:MM (Israel local time)");
      from = israelLocalToUtc(d, fromTime);
    } else if (!date || d === israelDate()) {
      from = new Date(Date.now() - 5 * 60_000);
    } else {
      from = israelLocalToUtc(d, "00:00");
    }
    const to = new Date(from.getTime() + (hours ?? 2) * 3600_000);
    return { date: d, from, to };
  }

  private formatRideStop(rs: StrideRideStop): Record<string, unknown> {
    const r = this.gtfs.getRoute(rs.gtfs_route__line_ref);
    const t = parseTimestamp(rs.arrival_time ?? rs.departure_time);
    return clean({
      time: t ? toIsraelHHMM(t) : undefined,
      time_iso: t ? toIsraelIso(t) : undefined,
      line_number: rs.gtfs_route__route_short_name || r?.shortName,
      line_ref: String(rs.gtfs_route__line_ref),
      operator: this.gtfs.agencyName(rs.gtfs_route__operator_ref) ?? rs.gtfs_route__agency_name,
      to: r?.destinationName ? `${r.destinationName}${r.destinationCity ? `, ${r.destinationCity}` : ""}` : undefined,
      stop_sequence: rs.stop_sequence,
      drop_off_only: rs.pickup_type === 1 ? true : undefined,
      boarding_only: rs.drop_off_type === 1 && rs.stop_sequence !== 1 ? true : undefined,
      journey_ref: rs.gtfs_ride__journey_ref ?? undefined,
    });
  }

  async getStopSchedule(a: { stop_code: string; line?: string; line_ref?: string; date?: string; from_time?: string; hours?: number; limit?: number }) {
    await this.gtfs.ensureLoaded();
    const stop = this.requireStop(a.stop_code);
    const w = this.dayWindow(a.date, a.from_time, Math.min(a.hours ?? 2, 24));
    const limit = a.limit ?? 100;
    const rows = await this.cachedStride(
      `sched:${a.stop_code}:${a.line ?? ""}:${a.line_ref ?? ""}:${w.from.toISOString()}:${w.to.toISOString()}`,
      () =>
        this.stride.rideStops({
          stopCode: a.stop_code,
          date: w.date,
          fromUtc: w.from,
          toUtc: w.to,
          lineRefs: a.line_ref,
          routeShortName: a.line,
          limit: 3000,
        }),
    );
    const departures = rows.map((r) => this.formatRideStop(r));
    const dropOffOnly = rows.filter((r) => r.pickup_type === 1).length;
    return clean({
      stop: this.formatStop(stop),
      date: w.date,
      from: toIsraelHHMM(w.from),
      to: toIsraelHHMM(w.to),
      source: "MOT GTFS planned timetable (via Open Bus Stride)",
      count: departures.length,
      departures: departures.slice(0, limit),
      truncated: departures.length > limit ? true : undefined,
      note:
        "Planned (scheduled) times, not live. Use get_stop_arrivals for real-time ETAs." +
        (dropOffOnly ? ` ${dropOffOnly} entries are drop_off_only: passengers can get off but NOT board there.` : ""),
    });
  }

  async getStopLines(a: { stop_code: string; date?: string }) {
    await this.gtfs.ensureLoaded();
    const stop = this.requireStop(a.stop_code);
    const date = a.date ?? israelDate();
    const from = israelLocalToUtc(date, "00:00");
    const to = israelLocalToUtc(date, "27:59");
    const rows = await this.cachedStride(`lines:${a.stop_code}:${date}`, () =>
      this.stride.rideStops({ stopCode: a.stop_code, date, fromUtc: from, toUtc: to, limit: 5000 }),
    );
    const byLine = new Map<string, { row: StrideRideStop; count: number; first: Date; last: Date; dropOffOnly: boolean }>();
    for (const r of rows) {
      const t = parseTimestamp(r.arrival_time ?? r.departure_time);
      if (!t) continue;
      const k = String(r.gtfs_route__line_ref);
      const g = byLine.get(k);
      if (!g) byLine.set(k, { row: r, count: 1, first: t, last: t, dropOffOnly: r.pickup_type === 1 });
      else {
        g.count++;
        if (t < g.first) g.first = t;
        if (t > g.last) g.last = t;
        if (r.pickup_type !== 1) g.dropOffOnly = false;
      }
    }
    const lines = [...byLine.entries()]
      .map(([lineRef, g]) => {
        const r = this.gtfs.getRoute(lineRef);
        return clean<Record<string, unknown>>({
          ...(r ? this.formatRoute(r) : { line_ref: lineRef, line_number: g.row.gtfs_route__route_short_name }),
          trips_today: g.count,
          first: toIsraelHHMM(g.first),
          last: toIsraelHHMM(g.last),
          drop_off_only: g.dropOffOnly || undefined,
        });
      })
      .sort((x, y) => String(x.line_number).localeCompare(String(y.line_number), "he", { numeric: true }));
    return { stop: this.formatStop(stop), date, count: lines.length, lines };
  }

  async searchLines(a: { line_number?: string; operator?: string; text?: string; mode?: string; limit?: number }) {
    await this.gtfs.ensureLoaded();
    if (!a.line_number && !a.text && !a.operator) throw new UserError("Provide line_number, text, or operator.");
    const res = this.gtfs.searchRoutes({
      lineNumber: a.line_number,
      operator: a.operator,
      text: a.text,
      mode: a.mode,
      limit: a.limit ?? 30,
    });
    return {
      count: res.length,
      lines: res.map((r) => this.formatRoute(r)),
      hint: "Each direction/variant of a line is a separate line_ref. Same line number can exist in several cities with different operators — check 'from'/'to'.",
    };
  }

  private async lineRide(lineRef: string, date: string) {
    const routes = await this.cachedStride(`route:${lineRef}:${date}`, () => this.stride.routes({ lineRefs: lineRef, date, limit: 1 }));
    if (!routes.length) {
      throw new UserError(`line_ref ${lineRef} has no service in the GTFS feed on ${date}. Use search_lines to get valid line_refs.`);
    }
    const rides = await this.cachedStride(`rides:${routes[0].id}`, () => this.stride.rides({ gtfsRouteId: routes[0].id, limit: 1 }));
    if (!rides.length) throw new UserError(`No trips found for line_ref ${lineRef} on ${date}.`);
    const stops = await this.cachedStride(`ridestops:${rides[0].id}`, () => this.stride.rideStops({ rideId: rides[0].id, limit: 500 }));
    return { route: routes[0], stops };
  }

  async getLineStops(a: { line_ref: string; date?: string }) {
    await this.gtfs.ensureLoaded();
    const date = a.date ?? israelDate();
    const { route, stops } = await this.lineRide(a.line_ref, date);
    const start = parseTimestamp(stops[0]?.departure_time ?? stops[0]?.arrival_time);
    const r = this.gtfs.getRoute(a.line_ref);
    return {
      line: r ? this.formatRoute(r) : { line_ref: a.line_ref, line_number: route.route_short_name, long_name: route.route_long_name },
      date,
      stop_count: stops.length,
      stops: stops.map((s) => {
        const t = parseTimestamp(s.arrival_time ?? s.departure_time);
        const local = this.gtfs.getStop(String(s.gtfs_stop__code));
        return clean({
          seq: s.stop_sequence,
          stop_code: String(s.gtfs_stop__code),
          name: s.gtfs_stop__name,
          name_en: local?.nameEn,
          city: s.gtfs_stop__city,
          lat: s.gtfs_stop__lat,
          lon: s.gtfs_stop__lon,
          minutes_from_start: t && start ? Math.round(minutesBetween(start, t)) : undefined,
          km_from_start: s.shape_dist_traveled != null ? Math.round(s.shape_dist_traveled / 100) / 10 : undefined,
          drop_off_only: s.pickup_type === 1 ? true : undefined,
          boarding_only: s.drop_off_type === 1 && s.stop_sequence !== 1 ? true : undefined,
        });
      }),
      note: "minutes_from_start is the planned travel time from the first stop (from one sample trip; varies by time of day).",
    };
  }

  async getLineSchedule(a: { line_ref: string; date?: string; stop_code?: string; from_time?: string; hours?: number }) {
    await this.gtfs.ensureLoaded();
    const date = a.date ?? israelDate();
    let stopCode = a.stop_code;
    if (!stopCode) {
      const { stops } = await this.lineRide(a.line_ref, date);
      if (!stops.length) throw new UserError(`No stops found for line_ref ${a.line_ref}`);
      stopCode = String(stops[0].gtfs_stop__code);
    }
    const res = await this.getStopSchedule({
      stop_code: stopCode,
      line_ref: a.line_ref,
      date,
      from_time: a.from_time ?? "00:00",
      hours: a.hours ?? 28,
      limit: 300,
    });
    const r = this.gtfs.getRoute(a.line_ref);
    return clean({
      line: r ? this.formatRoute(r) : { line_ref: a.line_ref },
      date,
      at_stop: res.stop,
      at_origin: a.stop_code ? undefined : true,
      count: res.count,
      times: (res.departures as Record<string, unknown>[]).map((d) => d.time),
      source: res.source,
    });
  }

  async getLineVehicles(a: { line_ref: string; minutes_back?: number }) {
    await this.gtfs.ensureLoaded();
    const minutesBack = Math.min(a.minutes_back ?? 20, 120);
    const now = new Date();
    const since = new Date(now.getTime() - minutesBack * 60_000);
    const rows = await this.cachedStride(`veh:${a.line_ref}:${Math.floor(now.getTime() / 60_000)}`, () =>
      this.stride.vehicleLocations({ lineRef: a.line_ref, sinceUtc: since, untilUtc: new Date(now.getTime() + 60_000), limit: 1000 }),
    );
    const latest = new Map<string, (typeof rows)[number]>();
    for (const v of rows) {
      const k = `${v.siri_ride__journey_ref}|${v.siri_ride__vehicle_ref}`;
      const cur = latest.get(k);
      if (!cur || v.recorded_at_time > cur.recorded_at_time) latest.set(k, v);
    }
    const r = this.gtfs.getRoute(a.line_ref);
    const vehicles = [...latest.values()]
      .sort((x, y) => (y.distance_from_journey_start ?? 0) - (x.distance_from_journey_start ?? 0))
      .map((v) => {
        const t = parseTimestamp(v.recorded_at_time)!;
        const sched = parseTimestamp(v.siri_ride__scheduled_start_time);
        return clean({
          vehicle: v.siri_ride__vehicle_ref,
          lat: v.lat,
          lon: v.lon,
          bearing: v.bearing ?? undefined,
          speed_kmh: v.velocity ?? undefined,
          km_from_trip_start: v.distance_from_journey_start != null ? Math.round(v.distance_from_journey_start / 100) / 10 : undefined,
          trip_scheduled_start: sched ? toIsraelHHMM(sched) : undefined,
          recorded_at: toIsraelHHMM(t),
          age_minutes: Math.round(minutesBetween(t, now)),
        });
      });
    return clean({
      line: r ? this.formatRoute(r) : { line_ref: a.line_ref },
      now: toIsraelIso(now),
      source: "MOT SIRI vehicle positions recorded by Open Bus Stride",
      count: vehicles.length,
      vehicles,
      note: "Positions are typically 2–15 minutes behind real time (archive pipeline). For live ETAs at a stop use get_stop_arrivals, which includes live vehicle positions.",
    });
  }

  async listOperators() {
    await this.gtfs.ensureLoaded();
    const counts = new Map<string, number>();
    for (const r of this.gtfs.routes.values()) counts.set(r.agencyId, (counts.get(r.agencyId) ?? 0) + 1);
    return {
      operators: [...this.gtfs.agencies.values()].map((a) =>
        clean({ operator_id: a.id, name: a.name, name_en: a.nameEn, url: a.url, phone: a.phone, routes: counts.get(a.id) ?? 0 }),
      ),
    };
  }

  async dataSourcesStatus() {
    let gtfsInfo: Record<string, unknown>;
    try {
      await this.gtfs.ensureLoaded();
      gtfsInfo = clean({
        ok: true,
        feed_published: this.gtfs.feedDate ? toIsraelIso(this.gtfs.feedDate) : undefined,
        loaded_at: this.gtfs.loadedAt ? toIsraelIso(this.gtfs.loadedAt) : undefined,
        stops: this.gtfs.stops.length,
        routes: this.gtfs.routes.size,
        operators: this.gtfs.agencies.size,
      });
    } catch (err) {
      gtfsInfo = { ok: false, error: (err as Error).message };
    }
    return {
      now: toIsraelIso(new Date()),
      static_gtfs: { url: this.cfg.gtfsUrl, ...gtfsInfo },
      realtime: {
        mode: this.cfg.realtimeProvider,
        providers_in_order: this.realtime.providerNames,
        mot_siri_key_configured: !!this.cfg.motSiriKey,
        curlbus_url: this.cfg.curlbusUrl,
      },
      timetables_and_vehicle_history: { stride_url: this.cfg.strideUrl },
    };
  }
}
