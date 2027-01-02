import { silentLogger } from "@transit/logger";
import { UserError, errorMessage } from "./errors.ts";
import { RealtimeService } from "./realtime.ts";
import { GtfsStatic } from "./sources/gtfs-static.ts";
import { GtfsTimetable, TimetableNotReadyError, addDays } from "./sources/gtfs-timetable.ts";
import { workerBuilder } from "./sources/timetable-build.ts";
import { NIGHT_ALTERNATIVES } from "./sources/night-stations.ts";
import { PLATFORM_BACKUP_FILE, PLATFORM_DB_FILE } from "./paths.ts";
import { PlatformStore } from "./sources/platform-store.ts";
import { ServiceAlertsClient } from "./sources/service-alerts.ts";
import { AlertFormatter } from "./alerts.ts";
import { StopNotFoundError } from "./sources/realtime-errors.ts";
import { StrideArrivalsProvider } from "./sources/stride-arrivals.ts";
import { StrideClient } from "./sources/stride.ts";
import { Cache, jsonSize } from "./util/cache.ts";
import { delayMinutes, isCancelled, matchPlanned, plannedWindow } from "./live-delay.ts";
import { nearestStopPerLine } from "./nearby.ts";
import { haversine } from "./util/geo.ts";
import {
  compareWays,
  dateOf,
  minuteOf,
  nextRuns,
  plannedNow,
  rideNow,
  ridesToWatch,
  routeStart,
  visitOf,
} from "./routes.ts";
import { TRUST_NOTE, arrivalTrust, dataAgeSeconds } from "./trust.ts";
import {
  closestToNow,
  followRun,
  lastSeen,
  pickAroundNow,
  pickByTime,
  startOf,
  vehicleOfRun,
} from "./trip.ts";

/** How to read to_stop in live arrivals. */
const TO_STOP_LIVE_NOTE =
  "to_stop: only lines planned to continue from this stop to to_stop are listed; arrives_at_to_stop is the ETA plus the line's planned ride (ride_minutes), not a live prediction there. This narrows one stop's list; it is not a route plan.";
/** How to read to_stop in the planned timetable. */
const TO_STOP_PLANNED_NOTE =
  "to_stop: only departures planned to continue to to_stop are listed, with arrives_at_to_stop and ride_minutes from the timetable. This narrows one stop's list; it is not a route plan.";
import {
  israelDate,
  israelLocalToUtc,
  minutesBetween,
  parseTimestamp,
  toIsraelHHMM,
  toIsraelIso,
} from "./util/time.ts";
import type { Config } from "./config.types.ts";
import type { NearbyStop } from "./nearby.types.ts";
import type { GetServiceAlertsProps } from "./alerts.types.ts";
import type { Route, Stop, StopSearchResult } from "./sources/gtfs-static.types.ts";
import type { PatternStop, StopCall } from "./sources/gtfs-timetable.types.ts";
import type { StopMonitoringResult, StopVisit } from "./sources/realtime.types.ts";
import type { StrideVehicleLocation } from "./sources/stride.types.ts";
import type { VehicleSource } from "./trip.types.ts";
import type { Ride, RideNow, SeenRun, Stage, WayPlan } from "./routes.types.ts";
import type {
  ArrivalGroup,
  FormatRideProps,
  FormatWayProps,
  FormatWayRunProps,
  GetRouteTimesProps,
  LiveRides,
  LiveRidesProps,
  LiveStateProps,
  NoDeparturesNoteProps,
  OtherDateProps,
  PlanWayProps,
  RideLegArgs,
  RidesOfLegProps,
  RouteLegArgs,
  TakenRideOfProps,
  GetLineScheduleProps,
  GetLineStopsProps,
  GetLineVehiclesProps,
  FindRunProps,
  FormatLastSeenProps,
  FormatLineVehicleProps,
  LineVehicle,
  RouteStartsProps,
  VehiclesOfLineProps,
  FormatRunProps,
  GetTripProps,
  RunCallsProps,
  RunVehicle,
  RunVehicleProps,
  TripNoteProps,
  ArrivalsNearProps,
  GetNearbyDeparturesProps,
  NearbyStopsProps,
  GetStopProps,
  GetStopArrivalsProps,
  GetStopLinesProps,
  GetStopScheduleProps,
  JsonObject,
  LineFilter,
  SearchLinesProps,
  RealtimeSource,
  SearchStopsProps,
  TransitServiceProps,
  StopSchedule,
  StopLineSummary,
  TimeWindow,
  WithCityProps,
  ParseLineFilterProps,
  ResultKeyProps,
  StopCallsProps,
  NoServiceNoteProps,
  EnglishPlaceProps,
  FetchStopVisitsProps,
  PlannedTrainTimesProps,
  FormatVisitProps,
  TimeWindowProps,
  MatchesLineProps,
  FormatCallProps,
  CallPlatformProps,
  ComputeStopScheduleProps,
  OpenStationNearbyProps,
  ComputeStopLinesProps,
  LineStopsProps,
  ComputeLineStopsProps,
  ContinuingToProps,
  ToStopFilter,
  ToStopForArrivalsProps,
  ArrivesThereProps,
  RequireTargetProps,
} from "./service.types.ts";

/** A run is followed from an hour before it starts to an hour and a half after it should end. */
const FOLLOW_BEFORE_MS = 60 * 60_000;
const FOLLOW_AFTER_MS = 90 * 60_000;
/** Most stops looked at around a point, and most asked for live arrivals (each is a stop board's worth of calls). */
const STOPS_NEARBY = 40;
const LIVE_STOPS_NEARBY = 8;
/** A line whose vehicle was due this long ago may still be on its way. */
const LATE_NEARBY_MS = 30 * 60_000;
/** What each arrival of a nearby list keeps: the vehicle's own details are one get_stop_arrivals away. */
const NEARBY_ARRIVAL_FIELDS = [
  "minutes",
  "eta",
  "planned",
  "delay_minutes",
  "cancelled",
  "trust",
  "data_age_seconds",
  "platform",
];

/** A route's rides are looked for around its date: late the evening before, for a trip under way, and the next morning. */
const ROUTE_HOURS_BEFORE = 4;
const ROUTE_HOURS_AFTER = 36;
/** A ride this far ahead has no vehicle on the road yet that says anything about it. */
const WATCH_AHEAD_MINUTES = 120;
/** Most lines asked about for one comparison, the soonest rides first. */
const MOST_WATCHED_LINES = 30;
/** Live data older than this is behind: too old to estimate from. */
const BEHIND_MINUTES = 10;
/** How to read route times. */
const ROUTES_NOTE =
  "The routes are the ones you passed in: this server planned none of them and only put times on them, so tell the user that the route is your suggestion. Each departure leaves with the walk to its first stop, and arrives after the last walk. status: tight (a change with under 2 minutes to spare after the walk), missed (the ride that the timetable gives leaves before the rider gets there, or is cancelled, so `change` counts on the next one and arrives is later than planned_arrives) or cancelled (the first ride is cancelled). arrives_first, fewest_changes and least_walking compare the next departure of each way, and say nothing of which is best.";

/** How far back the positions kept on our server go (`StridePositions`). */
const STORED_MINUTES = 30;
/** Most planned times named when the run asked for isn't found. */
const TIMES_NAMED = 40;

/** Remove undefined/null/empty-string fields so tool output stays compact. */
function compact<Shape extends JsonObject>(object: Shape): Shape {
  for (const key of Object.keys(object)) {
    if (object[key] === undefined || object[key] === null || object[key] === "") {
      delete object[key];
    }
  }
  return object;
}

/** The JSON objects in a list (none when it is not one). */
function objectsIn(value: unknown): JsonObject[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is JsonObject =>
          typeof item === "object" && item !== null && !Array.isArray(item),
      )
    : [];
}

/** Minutes to the first arrival of a line in a tool's answer. */
function minutesToNext(line: JsonObject): number {
  return Number(objectsIn(line.arrivals)[0]?.minutes);
}

/** When a live visit is due: its ETA, or for a cancelled run (which has none) its planned time. */
function arrivalTime(visit: StopVisit): Date | undefined {
  return visit.expectedArrival ?? (isCancelled(visit.status) ? visit.aimedArrival : undefined);
}

/** "name, city" (or just name); undefined without a name. */
function withCity({ name, city }: WithCityProps): string | undefined {
  if (!name) {
    return undefined;
  }
  return city ? `${name}, ${city}` : name;
}

/** The middle value of a non-empty list. */
function median(values: number[]): number {
  const sorted = values.toSorted((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Whether a part of a way is a walk. */
function isWalk(leg: RouteLegArgs): leg is Extract<RouteLegArgs, { walk_minutes: number }> {
  return "walk_minutes" in leg;
}

/** What names a ride among all others: its run, and where on it. */
function rideKey(ride: Ride): string {
  const { on, off } = ride;
  return `${on.trip}|${on.serviceDate}|${on.stopSequence}|${off.stopSequence}`;
}

/** "HH:MM" of a whole minute, in Israel. */
function clockAt(minute: number): string {
  return toIsraelHHMM(dateOf(minute));
}

/** The date of a whole minute, when it is another than the answer's own. */
function otherDate({ minute, date }: OtherDateProps): string | undefined {
  const day = israelDate(dateOf(minute));
  return day === date ? undefined : day;
}

/** A way's number as the caller counts them, from 1. */
function wayNumber(index: number | undefined): number | undefined {
  return index === undefined ? undefined : index + 1;
}

/** Parse a comma separated line_ref list into a set. */
function parseLineFilter({ line, lineRef }: ParseLineFilterProps): LineFilter {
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
  readonly timetable: GtfsTimetable;
  private readonly vehicles: VehicleSource;
  /** Train platforms learned from live data; undefined while there is nothing to learn from. */
  readonly platforms?: PlatformStore;
  /** MOT service alerts; undefined (and the tool unlisted) until their URL and key are set. */
  readonly alerts?: ServiceAlertsClient;
  /** Timetable build the station stops were last read from. */
  private stationsBuiltAt: string | undefined;
  // Stride vehicle positions further back than the store goes: one minute.
  private readonly vehiclesCache = new Cache<StrideVehicleLocation[]>({ ttlMs: 60_000, max: 200 });
  // Tool results that come only from the GTFS feed and the timetable index.
  // Keys include both versions, so a new feed is never answered from the old
  // one; entries also expire after 6 hours, and all together stay under 8 MB.
  private readonly results = new Cache<JsonObject>({
    ttlMs: 6 * 3_600_000,
    max: 5000,
    maxSize: 8 * 1024 * 1024,
    sizeOf: jsonSize,
  });
  private readonly schedules = new Cache<StopSchedule>({
    ttlMs: 6 * 3_600_000,
    max: 2000,
    maxSize: 8 * 1024 * 1024,
    sizeOf: jsonSize,
  });

  // The runs that make a ride of a route, which its view asks for again every 30 seconds.
  private readonly rides = new Cache<Ride[]>({
    ttlMs: 6 * 3_600_000,
    max: 500,
    // About 500 bytes a ride, for its two calls: 8 MB in all.
    maxSize: 16_000,
    sizeOf: (rides) => rides.length,
  });

  constructor({ config, ...dependencies }: TransitServiceProps) {
    this.config = config;
    const logger = dependencies.logger ?? silentLogger();
    this.gtfs =
      dependencies.gtfs ??
      new GtfsStatic({
        url: config.gtfsUrl,
        maxAgeHours: config.gtfsMaxAgeHours,
        logger: logger.child("gtfs"),
      });
    this.stride =
      dependencies.stride ??
      new StrideClient({ baseUrl: config.strideUrl, logger: logger.child("stride") });
    this.timetable =
      dependencies.timetable ??
      new GtfsTimetable({
        url: config.gtfsUrl,
        maxAgeHours: config.gtfsMaxAgeHours,
        logger: logger.child("timetable"),
        buildIndex: workerBuilder({
          logLevel: config.logLevel,
          logFormat: config.logFormat,
        }),
      });
    // Stride's recorded positions, read once for the stop board, a trip and a line's vehicles.
    const stridePositions = new StrideArrivalsProvider({
      stride: this.stride,
      gtfs: this.gtfs,
      timetable: this.timetable,
    });
    this.vehicles = dependencies.vehicles ?? stridePositions;
    this.realtime =
      dependencies.realtime ??
      new RealtimeService({
        config,
        // When curlbus (and SIRI) can't answer: estimates from Stride's recorded positions.
        fallback: stridePositions,
        logger: logger.child("realtime"),
      });
    // Platforms are learned only from MOT SIRI (curlbus does not report them):
    // without its key, only a database learned earlier is opened.
    this.platforms =
      dependencies.platforms === undefined
        ? PlatformStore.open({
            path: PLATFORM_DB_FILE,
            backupPath: PLATFORM_BACKUP_FILE,
            create: Boolean(config.motSiriKey),
          })
        : (dependencies.platforms ?? undefined);
    this.alerts =
      dependencies.alerts ??
      (config.motAlertsUrl && config.motAlertsKey
        ? new ServiceAlertsClient({
            url: config.motAlertsUrl,
            key: config.motAlertsKey,
            cacheSeconds: 60,
          })
        : undefined);
  }

  /** Cache key of a tool call: tool, feed versions, arguments. */
  private resultKey({ tool, args }: ResultKeyProps): string {
    const gtfsVersion = this.gtfs.loadedAt?.getTime() ?? 0;
    const timetableVersion = this.timetable.status().builtAt ?? "";
    // Learned platforms appear in planned departures, so a new one is a new result.
    const platformVersion = this.platforms?.version ?? 0;
    return `${tool}|${gtfsVersion}|${timetableVersion}|${platformVersion}|${JSON.stringify(args)}`;
  }

  /**
   * Tell GtfsStatic which stops trains and light rail call at, once per
   * timetable build. Until the timetable is ready no stop is a station, and
   * search, lookups and live arrivals still work.
   */
  private async refreshStations(): Promise<void> {
    const builtAt = this.timetable.status().builtAt;
    if (!builtAt || builtAt === this.stationsBuiltAt) {
      return;
    }
    const routeIds = (modes: string[]): string[] =>
      [...this.gtfs.routes.values()]
        .filter((route) => modes.includes(route.mode))
        .map((route) => route.id);
    try {
      this.gtfs.setStations({
        rail: await this.timetable.stopsServedBy(routeIds(["rail"])),
        lightRail: await this.timetable.stopsServedBy(routeIds(["light_rail", "subway"])),
      });
      this.stationsBuiltAt = builtAt;
    } catch (error) {
      if (!(error instanceof TimetableNotReadyError)) {
        throw error;
      }
    }
  }

  /**
   * Planned calls at every stop_id behind a stop (a terminal's platforms
   * included), merged in time order.
   */
  private async stopCalls({ stop, query }: StopCallsProps): Promise<StopCall[]> {
    const ids = stop.code ? this.gtfs.stopIds(stop.code) : [stop.id];
    const calls = await Promise.all(ids.map(async (stopId) => await query(stopId)));
    return calls.flat().toSorted((first, second) => first.time.getTime() - second.time.getTime());
  }

  /** Run a timetable query; "still indexing" becomes a message for the model. */
  private async fromTimetable<Result>(query: () => Promise<Result>): Promise<Result> {
    try {
      return await query();
    } catch (error) {
      if (error instanceof TimetableNotReadyError) {
        throw new UserError(error.message, { cause: error });
      }
      throw error;
    }
  }

  /** A note when the date is outside the feed's validity period, else undefined. */
  private async coverageNote(date: string): Promise<string | undefined> {
    const coverage = await this.fromTimetable(async () => await this.timetable.coverage());
    if (date < coverage.from || date > coverage.to) {
      return `${date} is outside the current MoT GTFS feed, which covers ${coverage.from} to ${coverage.to}. The feed is published daily; dates further ahead appear as it is extended.`;
    }
    return undefined;
  }

  /**
   * Why a stop has no planned service: outside the feed's dates, or Shabbat, or
   * (on a weekday) possibly a holiday. `span` says what was empty ("in this window").
   */
  private async noServiceNote({ date, span }: NoServiceNoteProps): Promise<string> {
    const outside = await this.coverageNote(date);
    if (outside) {
      return outside;
    }
    const [year, month, day] = date.split("-").map(Number);
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (weekday === 5 || weekday === 6) {
      return `No planned service here ${span}. ${date} is a ${weekday === 5 ? "Friday" : "Saturday"}: trains and most buses stop on Friday afternoon and resume on Saturday evening after Shabbat.`;
    }
    return `No planned service here ${span}. If ${date} is a holiday or a holiday eve, service is reduced or stopped; otherwise no line calls here then.`;
  }

  /** Tool-facing representation of a stop. */
  formatStop(stop: Stop | StopSearchResult): JsonObject {
    const platforms = stop.code ? this.gtfs.platforms(stop.code) : [];
    return compact({
      stop_code: stop.code,
      name: stop.name,
      name_en: stop.nameEn,
      city: stop.city,
      city_en: stop.cityEn,
      street: stop.street,
      platform: stop.platform,
      platforms: platforms.length ? platforms : undefined,
      also_known_as: stop.aliases?.length ? [...stop.aliases] : undefined,
      floor: stop.floor,
      lat: stop.lat,
      lon: stop.lon,
      is_station: this.gtfs.isStation(stop) ? true : undefined,
      distance_m: (stop as StopSearchResult).distanceMeters,
    });
  }

  /** A stop by its code and names alone, where its place doesn't matter. */
  private formatStopName(stop: Stop): JsonObject {
    return compact({ stop_code: stop.code, name: stop.name, name_en: stop.nameEn });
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
      from: withCity({ name: route.originName, city: route.originCity }),
      to: withCity({ name: route.destinationName, city: route.destinationCity }),
      to_en: this.englishPlace({ name: route.destinationName, city: route.destinationCity }),
      direction: route.direction,
      alternative,
      makat: route.makat,
      long_name: route.originName ? undefined : route.longName,
    });
  }

  /** English "name, city" from the GTFS translations table. */
  private englishPlace({ name, city }: EnglishPlaceProps): string | undefined {
    return withCity({
      name: this.gtfs.translate({ hebrew: name }),
      city: this.gtfs.translate({ hebrew: city }),
    });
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
  async searchStops(args: SearchStopsProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
    if (!args.query && !args.city && (args.lat === undefined || args.lon === undefined)) {
      throw new UserError("Provide at least one of: query, city, or lat+lon.");
    }
    return await this.results.get({
      key: this.resultKey({ tool: "search_stops", args }),
      loader: async () => await Promise.resolve(this.computeSearchStops(args)),
    });
  }

  /** search_stops, uncached. */
  private computeSearchStops(args: SearchStopsProps): JsonObject {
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
  async getStop(args: GetStopProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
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
  private async fetchStopVisits({
    stopCode,
    maxMinutes,
    lineRefs,
  }: FetchStopVisitsProps): Promise<StopMonitoringResult> {
    try {
      return await this.realtime.getStopVisits({
        stopCode,
        previewMinutes: maxMinutes,
        lineRefs: lineRefs && [...lineRefs],
      });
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
  async getStopArrivals(args: GetStopArrivalsProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
    const stop = this.gtfs.getStop(args.stop_code);
    const maxMinutes = args.max_minutes ?? 60;
    const limitPerLine = args.limit_per_line ?? 4;
    const toStop =
      args.to_stop === undefined
        ? undefined
        : await this.toStopForArrivals({
            stop: this.requireStop(args.stop_code),
            target: this.requireTarget({ stopCode: args.stop_code, toStop: args.to_stop }),
            maxMinutes,
          });
    const filter = parseLineFilter({ line: args.line, lineRef: args.line_ref });
    const result = await this.fetchStopVisits({
      stopCode: args.stop_code,
      maxMinutes,
      lineRefs: filter.lineRefs,
    });
    const now = new Date();
    const visits = result.visits.filter((visit) => {
      if (filter.lineNumber && visit.lineNumber !== filter.lineNumber) {
        return false;
      }
      if (filter.lineRefs && !(visit.lineRef && filter.lineRefs.has(visit.lineRef))) {
        return false;
      }
      if (toStop && !(visit.lineRef && toStop.rideMinutes.has(visit.lineRef))) {
        return false;
      }
      const time = arrivalTime(visit);
      if (!time) {
        return false;
      }
      const minutes = minutesBetween({ from: now, to: time });
      return minutes >= -1 && minutes <= maxMinutes;
    });
    const ordered = visits.toSorted(
      (first, second) =>
        (arrivalTime(first)?.getTime() ?? 0) - (arrivalTime(second)?.getTime() ?? 0),
    );
    const plannedTrains = await this.plannedTrainTimes({ stop, visits: ordered });
    // Stride estimates carry their own note; their age is part of the answer.
    // When Stride is too far behind, its note says the visits are planned times instead.
    const behind = result.liveBehind;
    const estimated = result.note !== undefined && !behind;
    this.learnPlatforms(ordered);

    const groups = new Map<string, ArrivalGroup>();
    for (const visit of ordered) {
      const key =
        visit.lineRef ?? `${visit.operatorRef}:${visit.lineNumber}:${visit.destinationStopCode}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          info: compact({
            ...this.describeVisitLine(visit),
            ride_minutes: visit.lineRef ? toStop?.rideMinutes.get(visit.lineRef) : undefined,
          }),
          arrivals: [],
        };
        groups.set(key, group);
      }
      if (group.arrivals.length < limitPerLine) {
        group.arrivals.push(
          compact({
            ...this.formatVisit({
              visit,
              now,
              stop,
              plannedTime: plannedTrains.get(visit),
              estimated,
              responseTime: result.responseTime,
            }),
            arrives_at_to_stop: this.arrivesThere({ visit, toStop }),
          }),
        );
      }
    }

    const filtered = Boolean(args.line || args.line_ref || args.to_stop);
    return compact({
      stop: stop ? this.formatStop(stop) : { stop_code: args.stop_code },
      to_stop: toStop ? this.formatStop(toStop.target) : undefined,
      now: toIsraelIso(now),
      source: result.provider,
      source_timestamp: toIsraelIso(result.responseTime),
      data_age_seconds: Math.max(
        0,
        Math.round((now.getTime() - result.responseTime.getTime()) / 1000),
      ),
      estimated: estimated || undefined,
      planned_fallback: behind ? true : undefined,
      newest_position_at: behind?.newestPosition ? toIsraelHHMM(behind.newestPosition) : undefined,
      live_data_unavailable: behind?.unavailable || undefined,
      live_data_behind_minutes: behind?.newestPosition
        ? Math.round(minutesBetween({ from: behind.newestPosition, to: now }))
        : undefined,
      window_minutes: maxMinutes,
      filter: filtered
        ? compact({ line: args.line, line_ref: args.line_ref, to_stop: args.to_stop })
        : undefined,
      total_arrivals: visits.length,
      lines: [...groups.values()].map((group) => ({ ...group.info, arrivals: group.arrivals })),
      note: visits.length
        ? `${
            result.note ??
            "ETAs are live SIRI predictions from the operators' GPS. 'minutes' is time from now; 'planned' and 'delay_minutes' compare with the timetable when known. cancelled: true marks a run the operator cancelled, shown at its planned time. Vehicles with no live tracking may be missing; compare with get_stop_schedule."
          } ${TRUST_NOTE}${toStop ? ` ${TO_STOP_LIVE_NOTE}` : ""}`
        : `No live arrivals${filtered ? " for this filter" : ""} in the next ${maxMinutes} minutes. ${toStop && toStop.rideMinutes.size === 0 ? "No line that serves this stop now is planned to continue to to_stop. " : ""}The line may not serve this stop, may not be running now, or the vehicle may not be transmitting. Check get_stop_schedule for planned times.`,
    });
  }

  /** The stops around a point that have a line to board soon, nearest first, with those lines. */
  private async nearbyStops({
    lat,
    lon,
    radiusMeters,
    maxMinutes,
    now,
  }: NearbyStopsProps): Promise<NearbyStop[]> {
    const from = new Date(now.getTime() - LATE_NEARBY_MS);
    const to = new Date(now.getTime() + maxMinutes * 60_000);
    const stops = this.gtfs.searchStops({ lat, lon, radiusMeters, limit: STOPS_NEARBY });
    return await this.fromTimetable(
      async () =>
        await Promise.all(
          stops.map(async (stop) => {
            const calls = await this.stopCalls({
              stop,
              query: async (stopId) => await this.timetable.callsBetween({ stopId, from, to }),
            });
            const boarding = calls.filter((call) => call.pickupType !== 1);
            return { stop, lineRefs: new Set(boarding.map((call) => call.routeId)) };
          }),
        ),
    );
  }

  /** One nearby stop's arrivals on the lines it was chosen for, each line saying where it stops. */
  private async arrivalsNear({ near, maxMinutes }: ArrivalsNearProps): Promise<JsonObject[]> {
    const { stop, lineRefs } = near;
    const board = await this.getStopArrivals({
      stop_code: stop.code,
      line_ref: [...lineRefs].join(","),
      max_minutes: maxMinutes,
      limit_per_line: 2,
    });
    return objectsIn(board.lines).map((line) => ({
      ...line,
      stop_code: stop.code,
      stop_name: stop.name,
      stop_name_en: stop.nameEn,
      distance_m: stop.distanceMeters,
      arrivals: objectsIn(line.arrivals).map((arrival) =>
        Object.fromEntries(
          NEARBY_ARRIVAL_FIELDS.filter((field) => arrival[field] !== undefined).map((field) => [
            field,
            arrival[field],
          ]),
        ),
      ),
    }));
  }

  /** get_nearby_departures: each line around a point, at its nearest stop, soonest first. */
  async getNearbyDepartures(args: GetNearbyDeparturesProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
    const now = new Date();
    const radiusMeters = args.radius_m ?? 400;
    const maxMinutes = args.max_minutes ?? 15;
    const limit = args.limit ?? 25;
    const around = await this.nearbyStops({
      lat: args.lat,
      lon: args.lon,
      radiusMeters,
      maxMinutes,
      now,
    });
    const chosen = nearestStopPerLine({ stops: around, maxStops: LIVE_STOPS_NEARBY });
    const answers = await Promise.allSettled(
      chosen.map(async (near) => await this.arrivalsNear({ near, maxMinutes })),
    );
    const failed = answers.filter((answer) => answer.status === "rejected");
    if (failed.length && failed.length === answers.length) {
      throw failed[0].reason;
    }
    const lines = answers
      .flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []))
      .toSorted((first, second) => minutesToNext(first) - minutesToNext(second));
    const why = around.length
      ? `Nothing leaves within ${radiusMeters} m in the next ${maxMinutes} minutes. Try a larger radius_m or max_minutes; get_stop_schedule has later times.`
      : `No stop within ${radiusMeters} m of this point. Try a larger radius_m, or search_stops for the place.`;
    return compact({
      center: { lat: args.lat, lon: args.lon },
      radius_m: radiusMeters,
      window_minutes: maxMinutes,
      now: toIsraelIso(now),
      stops_nearby: around.length,
      count: lines.length,
      lines: lines.slice(0, limit).map((line) => compact(line)),
      truncated: lines.length > limit ? true : undefined,
      stops_failed: failed.length || undefined,
      note: lines.length
        ? `Each line is listed once, at the nearest stop where it can be boarded; distance_m is a straight line, so check there is time to walk there. ${TRUST_NOTE}`
        : why,
    });
  }

  /** The stop a rider wants to reach; it must exist and differ from where they board. */
  private requireTarget({ stopCode, toStop }: RequireTargetProps): Stop {
    if (toStop === stopCode) {
      throw new UserError("to_stop must be a different stop from stop_code.");
    }
    return this.requireStop(toStop);
  }

  /**
   * For each planned call at a stop, the same trip's later call at the
   * target, where riders may get off. Calls that board no one, and trips that
   * never reach the target after this stop, are left out.
   */
  private async continuingTo({
    calls,
    target,
  }: ContinuingToProps): Promise<Map<StopCall, StopCall>> {
    const serviceDates = [...new Set(calls.map((call) => call.serviceDate))];
    const targetCalls = await this.stopCalls({
      stop: target,
      query: async (stopId) => await this.timetable.callsOnServiceDates({ stopId, serviceDates }),
    });
    const byTrip = new Map<string, StopCall>();
    for (const call of targetCalls) {
      if (call.dropOffType !== 1) {
        byTrip.set(`${call.trip}|${call.serviceDate}`, call);
      }
    }
    const continuing = new Map<StopCall, StopCall>();
    for (const call of calls) {
      const there = byTrip.get(`${call.trip}|${call.serviceDate}`);
      if (call.pickupType !== 1 && there && there.stopSequence > call.stopSequence) {
        continuing.set(call, there);
      }
    }
    return continuing;
  }

  /**
   * The lines at a stop whose planned trips around now continue to the
   * target, each with its typical (median) planned ride there in minutes.
   */
  private async toStopForArrivals({
    stop,
    target,
    maxMinutes,
  }: ToStopForArrivalsProps): Promise<ToStopFilter> {
    const now = Date.now();
    const from = new Date(now - 2 * 3_600_000);
    const to = new Date(now + (maxMinutes + 60) * 60_000);
    const continuing = await this.fromTimetable(async () => {
      const calls = await this.stopCalls({
        stop,
        query: async (stopId) => await this.timetable.callsBetween({ stopId, from, to }),
      });
      return await this.continuingTo({ calls, target });
    });
    const rides = new Map<string, number[]>();
    for (const [call, there] of continuing) {
      const minutes = Math.round(minutesBetween({ from: call.time, to: there.time }));
      rides.set(call.routeId, [...(rides.get(call.routeId) ?? []), minutes]);
    }
    return {
      target,
      rideMinutes: new Map([...rides].map(([routeId, minutes]) => [routeId, median(minutes)])),
    };
  }

  /** When a live arrival should reach to_stop: its ETA plus the line's planned ride. */
  private arrivesThere({ visit, toStop }: ArrivesThereProps): string | undefined {
    const ride = visit.lineRef ? toStop?.rideMinutes.get(visit.lineRef) : undefined;
    const time = arrivalTime(visit);
    if (ride === undefined || !time || isCancelled(visit.status)) {
      return undefined;
    }
    return toIsraelHHMM(new Date(time.getTime() + ride * 60_000));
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
        ? withCity({ name: destination.name, city: destination.city })
        : withCity({ name: route?.destinationName, city: route?.destinationCity }),
      destination_en: destination?.nameEn
        ? withCity({ name: destination.nameEn, city: destination.cityEn })
        : this.englishPlace({ name: route?.destinationName, city: route?.destinationCity }),
      direction: visit.directionRef,
    });
  }

  /**
   * Planned times of the live train arrivals that the feed sent without one, from
   * the timetable. Live arrivals never fail for this: without a timetable the map
   * is empty.
   */
  private async plannedTrainTimes({
    stop,
    visits,
  }: PlannedTrainTimesProps): Promise<Map<StopVisit, Date>> {
    const planned = new Map<StopVisit, Date>();
    const trains = visits.filter(
      (visit) =>
        !visit.aimedArrival &&
        visit.expectedArrival &&
        visit.lineRef &&
        this.gtfs.getRoute(visit.lineRef)?.mode === "rail",
    );
    const times = trains.flatMap((visit) => visit.expectedArrival ?? []);
    if (!stop || times.length === 0) {
      return planned;
    }
    const window = plannedWindow({ earliest: times[0], latest: times.at(-1) ?? times[0] });
    let calls: StopCall[];
    try {
      calls = await this.stopCalls({
        stop,
        query: async (stopId) =>
          await this.timetable.callsBetween({ stopId, from: window.from, to: window.to }),
      });
    } catch {
      return planned;
    }
    for (const visit of trains) {
      const routeCalls = calls
        .filter((call) => call.routeId === visit.lineRef)
        .map((call) => call.time);
      const match = visit.expectedArrival
        ? matchPlanned({ expected: visit.expectedArrival, planned: routeCalls })
        : undefined;
      if (match) {
        planned.set(visit, match);
      }
    }
    return planned;
  }

  /** Remember the platform live data reports for each train, for its planned calls. */
  private learnPlatforms(visits: StopVisit[]): void {
    if (!this.platforms) {
      return;
    }
    for (const visit of visits) {
      const route = visit.lineRef ? this.gtfs.getRoute(visit.lineRef) : undefined;
      if (visit.platform && route?.mode === "rail" && !isCancelled(visit.status)) {
        this.platforms.record({
          train: route.shortName,
          stopCode: visit.stopCode,
          platform: visit.platform,
        });
      }
    }
  }

  /** One arrival: minutes from now, ETA, vehicle and its distance from the stop. */
  private formatVisit({
    visit,
    now,
    stop,
    plannedTime,
    estimated = false,
    responseTime,
  }: FormatVisitProps): JsonObject {
    const expected = arrivalTime(visit) ?? now;
    const planned = visit.aimedArrival ?? plannedTime;
    const cancelled = isCancelled(visit.status);
    const straightLine =
      visit.vehicleLocation && stop
        ? Math.round(haversine({ from: visit.vehicleLocation, to: stop }))
        : undefined;
    const hasRouteDistance = visit.distanceFromStopMeters !== undefined;
    const trust = arrivalTrust({ visit, estimated });
    return compact({
      minutes: Math.max(0, Math.round(minutesBetween({ from: now, to: expected }))),
      eta: toIsraelHHMM(expected),
      eta_iso: toIsraelIso(expected),
      planned: planned ? toIsraelHHMM(planned) : undefined,
      // A time taken from the timetable has no delay to show: 0 would read as "on time".
      delay_minutes:
        planned && visit.expectedArrival && !cancelled && !visit.fromTimetable
          ? delayMinutes({ expected: visit.expectedArrival, planned })
          : undefined,
      cancelled: cancelled || undefined,
      trust,
      data_age_seconds:
        trust === "planned" ? undefined : dataAgeSeconds({ visit, responseTime, now }),
      platform: visit.platform,
      trip_departed_origin_at: visit.originAimedDeparture
        ? toIsraelHHMM(visit.originAimedDeparture)
        : undefined,
      vehicle: visit.vehicleRef,
      vehicle_location: visit.vehicleLocation,
      distance_from_stop_m: hasRouteDistance ? visit.distanceFromStopMeters : undefined,
      straight_line_distance_m: hasRouteDistance ? undefined : straightLine,
      trip_ref: visit.tripRef,
      status: visit.status,
      recorded_at: estimated && visit.recordedAt ? toIsraelHHMM(visit.recordedAt) : undefined,
    });
  }

  /** Resolve date / from_time / hours into a UTC window (default: from 5 minutes ago today). */
  private timeWindow({ date, fromTime, hours }: TimeWindowProps): TimeWindow {
    const serviceDate = date ?? israelDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
      throw new UserError("date must be YYYY-MM-DD");
    }
    let from: Date;
    if (fromTime) {
      if (!/^\d{1,2}:\d{2}$/.test(fromTime)) {
        throw new UserError("from_time must be HH:MM (Israel local time)");
      }
      from = israelLocalToUtc({ date: serviceDate, time: fromTime });
    } else if (!date || serviceDate === israelDate()) {
      // Whole minutes, so repeated "from now" questions share a cache entry.
      from = new Date(Math.floor((Date.now() - 5 * 60_000) / 60_000) * 60_000);
    } else {
      from = israelLocalToUtc({ date: serviceDate, time: "00:00" });
    }
    const to = new Date(from.getTime() + (hours ?? 2) * 3_600_000);
    return { date: serviceDate, from, to };
  }

  /** True when a planned call matches a line filter (public number and/or line_refs). */
  private matchesLine({ call, filter }: MatchesLineProps): boolean {
    if (filter.lineRefs && !filter.lineRefs.has(call.routeId)) {
      return false;
    }
    return !filter.lineNumber || this.gtfs.getRoute(call.routeId)?.shortName === filter.lineNumber;
  }

  /**
   * One planned stop call (departure) from the timetable. Trains show their
   * train number. Kept short, since a schedule lists many: the time is HH:MM,
   * with `next_day` for a call after midnight of the service date.
   */
  private formatCall({ call, date }: FormatCallProps): JsonObject {
    const route = this.gtfs.getRoute(call.routeId);
    return compact({
      time: toIsraelHHMM(call.time),
      next_day: israelDate(call.time) === date ? undefined : true,
      line_number: route?.shortName,
      line_ref: call.routeId,
      mode: route?.mode,
      operator: this.gtfs.agencyName(route?.agencyId),
      to: withCity({ name: route?.destinationName, city: route?.destinationCity }),
      to_en: this.englishPlace({ name: route?.destinationName, city: route?.destinationCity }),
      ...this.callPlatform({ call, route }),
      drop_off_only: call.pickupType === 1 ? true : undefined,
      boarding_only: call.dropOffType === 1 && call.stopSequence !== 1 ? true : undefined,
    });
  }

  /**
   * A planned call's platform: the feed's own (bus terminals), else for trains
   * the one learned from live data, marked as such.
   */
  private callPlatform({ call, route }: CallPlatformProps): JsonObject {
    const stop = this.gtfs.stopsById.get(call.stopId);
    if (stop?.platform) {
      return { platform: stop.platform };
    }
    const learned =
      route?.mode === "rail" && stop
        ? this.platforms?.lookup({ train: route.shortName, stopCode: stop.code })
        : undefined;
    return learned ? { platform: learned, platform_source: "live_history" } : {};
  }

  /** get_stop_schedule */
  async getStopSchedule(args: GetStopScheduleProps): Promise<StopSchedule> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
    const stop = this.requireStop(args.stop_code);
    const window = this.timeWindow({
      date: args.date,
      fromTime: args.from_time,
      hours: Math.min(args.hours ?? 2, 28),
    });
    const key = this.resultKey({
      tool: "get_stop_schedule",
      args: {
        ...args,
        from: window.from.toISOString(),
        to: window.to.toISOString(),
      },
    });
    return await this.schedules.get({
      key,
      loader: async () => await this.computeStopSchedule({ args, stop, window }),
    });
  }

  /** get_stop_schedule for a resolved stop and window, uncached. */
  private async computeStopSchedule({
    args,
    stop,
    window,
  }: ComputeStopScheduleProps): Promise<StopSchedule> {
    const limit = args.limit ?? 30;
    const filter = parseLineFilter({ line: args.line, lineRef: args.line_ref });
    const calls = await this.fromTimetable(
      async () =>
        await this.stopCalls({
          stop,
          query: async (stopId) =>
            await this.timetable.callsBetween({ stopId, from: window.from, to: window.to }),
        }),
    );
    const target =
      args.to_stop === undefined
        ? undefined
        : this.requireTarget({ stopCode: args.stop_code, toStop: args.to_stop });
    const lineCalls = calls.filter((call) => this.matchesLine({ call, filter }));
    const continuing = target
      ? await this.fromTimetable(async () => await this.continuingTo({ calls: lineCalls, target }))
      : undefined;
    const matching = continuing ? lineCalls.filter((call) => continuing.has(call)) : lineCalls;
    const departures = matching.map((call) => {
      const there = continuing?.get(call);
      return compact({
        ...this.formatCall({ call, date: window.date }),
        arrives_at_to_stop: there ? toIsraelHHMM(there.time) : undefined,
        ride_minutes: there
          ? Math.round(minutesBetween({ from: call.time, to: there.time }))
          : undefined,
      });
    });
    const dropOffOnly = matching.filter((call) => call.pickupType === 1).length;
    const alternative =
      departures.length || filter.lineNumber || filter.lineRefs || target
        ? undefined
        : await this.openStationNearby({ stop, window });
    const empty = departures.length
      ? undefined
      : await this.noServiceNote({ date: window.date, span: "in this window" });
    return compact({
      stop: this.formatStop(stop),
      to_stop: target ? this.formatStop(target) : undefined,
      date: window.date,
      from: toIsraelHHMM(window.from),
      to: toIsraelHHMM(window.to),
      source: "MOT GTFS planned timetable",
      trust: "planned",
      filter:
        args.line || args.line_ref || args.to_stop
          ? compact({ line: args.line, line_ref: args.line_ref, to_stop: args.to_stop })
          : undefined,
      count: departures.length,
      departures: departures.slice(0, limit),
      truncated: departures.length > limit ? true : undefined,
      alternative,
      note:
        (alternative
          ? `No trains stop here in this window: the station is closed then. The nearest open station, ${String(alternative.name)} (stop_code ${String(alternative.stop_code)}), has trains; see alternative.`
          : target && !departures.length
            ? "No planned departure from this stop in this window continues to to_stop. It may need a transfer, or run at other hours."
            : (empty ??
              "Planned (scheduled) times, not live. Use get_stop_arrivals for real-time ETAs.")) +
        (target && departures.length ? ` ${TO_STOP_PLANNED_NOTE}` : "") +
        (dropOffOnly
          ? ` ${dropOffOnly} entries are drop_off_only: passengers can get off but NOT board there.`
          : ""),
    });
  }

  /**
   * For a train station that closes at night: the nearby station that stays
   * open, with its train departures in the same window. Undefined when the
   * station is not on the list or the open one has no trains then either.
   */
  private async openStationNearby({
    stop,
    window,
  }: OpenStationNearbyProps): Promise<JsonObject | undefined> {
    const open = this.gtfs.getStop(NIGHT_ALTERNATIVES[stop.code] ?? "");
    if (!open) {
      return undefined;
    }
    const calls = await this.stopCalls({
      stop: open,
      query: async (stopId) =>
        await this.timetable.callsBetween({ stopId, from: window.from, to: window.to }),
    });
    const trains = calls.filter(
      (call) => call.pickupType !== 1 && this.gtfs.getRoute(call.routeId)?.mode === "rail",
    );
    if (!trains.length) {
      return undefined;
    }
    return compact({
      ...this.formatStop(open),
      distance_m: Math.round(haversine({ from: stop, to: open })),
      count: trains.length,
      departures: trains.slice(0, 10).map((call) => this.formatCall({ call, date: window.date })),
    });
  }

  /** Group a service day of stop calls by line: trip count, first/last time, drop-off-only flag. */
  private summarizeLines(calls: StopCall[]): StopLineSummary[] {
    const byLine = new Map<string, StopLineSummary>();
    for (const call of calls) {
      const summary = byLine.get(call.routeId);
      if (!summary) {
        byLine.set(call.routeId, {
          lineRef: call.routeId,
          shortName: this.gtfs.getRoute(call.routeId)?.shortName ?? "",
          count: 1,
          first: call.time,
          last: call.time,
          dropOffOnly: call.pickupType === 1,
        });
        continue;
      }
      summary.count++;
      if (call.time < summary.first) {
        summary.first = call.time;
      }
      if (call.time > summary.last) {
        summary.last = call.time;
      }
      if (call.pickupType !== 1) {
        summary.dropOffOnly = false;
      }
    }
    return [...byLine.values()];
  }

  /** get_stop_lines */
  async getStopLines(args: GetStopLinesProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
    const stop = this.requireStop(args.stop_code);
    const date = this.serviceDate(args.date);
    return await this.results.get({
      key: this.resultKey({ tool: "get_stop_lines", args: { stop: stop.code, date } }),
      loader: async () => await this.computeStopLines({ stop, date }),
    });
  }

  /** get_stop_lines for a resolved stop and date, uncached. */
  private async computeStopLines({ stop, date }: ComputeStopLinesProps): Promise<JsonObject> {
    const calls = await this.fromTimetable(
      async () =>
        await this.stopCalls({
          stop,
          query: async (stopId) =>
            await this.timetable.callsOnServiceDates({ stopId, serviceDates: [date] }),
        }),
    );
    const lines = this.summarizeLines(calls)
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
    return compact({
      stop: this.formatStop(stop),
      date,
      count: lines.length,
      lines,
      note: lines.length ? undefined : await this.noServiceNote({ date, span: "on this date" }),
    });
  }

  /** A YYYY-MM-DD service date, today in Israel by default. */
  private serviceDate(date?: string): string {
    const serviceDate = date ?? israelDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) {
      throw new UserError("date must be YYYY-MM-DD");
    }
    return serviceDate;
  }

  /** search_lines */
  async searchLines(args: SearchLinesProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    if (!args.line_number && !args.text && !args.operator) {
      throw new UserError("Provide line_number, text, or operator.");
    }
    return await this.results.get({
      key: this.resultKey({ tool: "search_lines", args }),
      loader: async () => await Promise.resolve(this.computeSearchLines(args)),
    });
  }

  /** search_lines, uncached. */
  private computeSearchLines(args: SearchLinesProps): JsonObject {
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

  /** The stops of a line (one sample trip, on the way most trips take that day), checking that it runs then. */
  private async lineStops({ lineRef, date }: LineStopsProps): Promise<PatternStop[]> {
    const stops = await this.fromTimetable(
      async () => await this.timetable.usualStops({ routeId: lineRef, date }),
    );
    if (!stops.length) {
      throw new UserError(
        `line_ref ${lineRef} has no trips in the current MoT GTFS feed. Use search_lines to get valid line_refs.`,
      );
    }
    if (!(await this.timetable.routeRunsOn({ routeId: lineRef, date }))) {
      throw new UserError(
        (await this.coverageNote(date)) ??
          `line_ref ${lineRef} has no service on ${date} (it may not run on that weekday or holiday). Try another date, or get_stop_lines for the lines at a stop.`,
      );
    }
    return stops;
  }

  /** get_line_stops */
  async getLineStops(args: GetLineStopsProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const date = this.serviceDate(args.date);
    return await this.results.get({
      key: this.resultKey({ tool: "get_line_stops", args: { line_ref: args.line_ref, date } }),
      loader: async () => await this.computeLineStops({ args, date }),
    });
  }

  /** get_line_stops for a resolved date, uncached. */
  private async computeLineStops({ args, date }: ComputeLineStopsProps): Promise<JsonObject> {
    const stops = await this.lineStops({ lineRef: args.line_ref, date });
    const route = this.gtfs.getRoute(args.line_ref);
    return {
      line: route ? this.formatRoute(route) : { line_ref: args.line_ref },
      date,
      stop_count: stops.length,
      stops: stops.map((patternStop) => {
        const stop = this.gtfs.stopsById.get(patternStop.stopId);
        return compact({
          seq: patternStop.stopSequence,
          stop_code: stop?.code,
          name: stop?.name,
          name_en: stop?.nameEn,
          city: stop?.city,
          lat: stop?.lat,
          lon: stop?.lon,
          minutes_from_start: Math.round(patternStop.secondsFromStart / 60),
          drop_off_only: patternStop.pickupType === 1 ? true : undefined,
          boarding_only:
            patternStop.dropOffType === 1 && patternStop.stopSequence !== 1 ? true : undefined,
        });
      }),
      note: "minutes_from_start is the planned travel time from the first stop (from one sample trip; varies by time of day).",
    };
  }

  /** get_line_schedule */
  async getLineSchedule(args: GetLineScheduleProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const date = this.serviceDate(args.date);
    let stopCode = args.stop_code;
    if (!stopCode) {
      const [origin] = await this.lineStops({ lineRef: args.line_ref, date });
      stopCode = this.gtfs.stopsById.get(origin.stopId)?.code;
      if (!stopCode) {
        throw new UserError(
          `The first stop of line_ref ${args.line_ref} is not in the stops table.`,
        );
      }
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
      note: schedule.count ? undefined : schedule.note,
    });
  }

  /**
   * The run a rider means: the line's call at the stop (its first stop when
   * none is named) nearest to the time asked for, or, without a time, the run
   * under way or coming next. A date alone is enough when the line runs once
   * that day, as a train does.
   */
  private async findRun({ args, stop, now }: FindRunProps): Promise<StopCall> {
    const date = this.serviceDate(args.date);
    const today = israelDate(now);
    const wanted =
      args.time === undefined
        ? undefined
        : args.date === undefined
          ? closestToNow({ time: args.time, now })
          : israelLocalToUtc({ date, time: args.time });
    const day = wanted ? israelDate(wanted) : date;
    const pattern = await this.timetable.routePattern(args.line_ref);
    const [origin] = pattern;
    if (!origin) {
      throw new UserError(
        `line_ref ${args.line_ref} has no trips in the current MoT GTFS feed. Use search_lines to get valid line_refs.`,
      );
    }
    // The day before too, since a trip after midnight belongs to it; the day after for the next run.
    const serviceDates = [-1, 0, 1].map((days) => addDays({ date: day, days }));
    const stopIds = stop ? this.gtfs.stopIds(stop.code) : [origin.stopId];
    const found = await Promise.all(
      stopIds.map(
        async (stopId) => await this.timetable.callsOnServiceDates({ stopId, serviceDates }),
      ),
    );
    const calls = found
      .flat()
      .filter((call) => call.routeId === args.line_ref)
      .toSorted((first, second) => first.time.getTime() - second.time.getTime());
    const ofDay = calls.filter((call) => israelDate(call.time) === day);
    const rideMs = stop ? 0 : (pattern.at(-1)?.secondsFromStart ?? 0) * 1000;
    let run: StopCall | undefined;
    if (wanted) {
      run = pickByTime({ calls, wanted });
    } else if (args.date === undefined || date === today) {
      run = pickAroundNow({ calls, now, rideMs });
    } else {
      run = ofDay.length === 1 ? ofDay[0] : undefined;
    }
    if (run) {
      return run;
    }
    const where = stop ? `at stop ${stop.code}` : "from its first stop";
    if (!ofDay.length) {
      throw new UserError(
        (await this.coverageNote(day)) ??
          `line_ref ${args.line_ref} has no planned run ${where} on ${day}. Try another date, or get_line_stops for the stops it serves.`,
      );
    }
    const times = ofDay.map((call) => toIsraelHHMM(call.time));
    const more = times.length > TIMES_NAMED ? `, and ${times.length - TIMES_NAMED} more` : "";
    throw new UserError(
      `${args.time ? `No run of line_ref ${args.line_ref} around ${args.time}` : `line_ref ${args.line_ref} has ${times.length} runs: pass time`} ${where} on ${day}. Planned times: ${times.slice(0, TIMES_NAMED).join(", ")}${more}.`,
    );
  }

  /**
   * The vehicle last seen on a run. Asked for only while the run can be on the
   * road, so a trip of another day never waits for (or loads) Stride.
   */
  private async runVehicle({ run, calls, now }: RunVehicleProps): Promise<RunVehicle> {
    const start = calls[0].time;
    const end = calls[calls.length - 1].time;
    if (
      now.getTime() < start.getTime() - FOLLOW_BEFORE_MS ||
      now.getTime() > end.getTime() + FOLLOW_AFTER_MS
    ) {
      return {};
    }
    let positions: StrideVehicleLocation[];
    try {
      positions = await this.vehicles.linePositions(run.routeId);
    } catch {
      // Stride is slow or down: the timetable, marked as such.
      return { unavailable: true };
    }
    const starts = await this.routeStarts({
      routeId: run.routeId,
      stopId: calls[0].stopId,
      serviceDate: run.serviceDate,
    });
    return {
      vehicle: vehicleOfRun({ positions, start, starts: starts.map((call) => call.time), now }),
    };
  }

  /** The line's planned departures from its first stop, from the day before a service date to the day after. */
  private async routeStarts({
    routeId,
    stopId,
    serviceDate,
  }: RouteStartsProps): Promise<StopCall[]> {
    const serviceDates = [-1, 0, 1].map((days) => addDays({ date: serviceDate, days }));
    const departures = await this.timetable.callsOnServiceDates({ stopId, serviceDates });
    return departures.filter((call) => call.routeId === routeId);
  }

  /** Where a run's vehicle was when it last reported, and how late it was there. */
  private formatLastSeen({
    seen,
    vehicle,
    calls,
    stops,
    now,
  }: FormatLastSeenProps): JsonObject | undefined {
    if (!seen || !vehicle) {
      return undefined;
    }
    const stop = stops[seen.index];
    return compact({
      vehicle: vehicle.siri_ride__vehicle_ref,
      lat: vehicle.lat,
      lon: vehicle.lon,
      bearing: vehicle.bearing ?? undefined,
      speed_kmh: vehicle.velocity ?? undefined,
      [seen.atStop ? "at_stop" : "after_stop"]: stop
        ? { seq: calls[seen.index].stopSequence, ...this.formatStopName(stop) }
        : undefined,
      delay_minutes: Math.round(seen.delayMs / 60_000),
      recorded_at: toIsraelHHMM(seen.recordedAt),
      data_age_seconds: Math.max(0, Math.round((now.getTime() - seen.recordedAt.getTime()) / 1000)),
    });
  }

  /** How to read a trip's times. */
  private tripNote({ progress, unavailable, incomplete }: TripNoteProps): string {
    const seen = progress.lastSeen;
    const why = progress.estimated
      ? "expected times are estimates: how late the vehicle was at its last recorded position (last_seen), carried on to the stops ahead. Say how old that is."
      : unavailable
        ? "Live data is unavailable (Open Bus Stride did not answer in time), so these are planned timetable times, not live."
        : seen
          ? "The vehicle's last position is too old to estimate from, so the times are the planned timetable; last_seen says where it was and how late then. Say so when answering."
          : "No vehicle has reported on this run lately, so these are planned timetable times, not live.";
    return `${why} passed: the vehicle has left that stop, or should have by now.${
      incomplete ? " This run also makes stops that are not listed (gaps in seq)." : ""
    }`;
  }

  /** get_trip: one run of a line, stop by stop, with its live delay. */
  async getTrip(args: GetTripProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
    const now = new Date();
    const stop = args.stop_code === undefined ? undefined : this.requireStop(args.stop_code);
    return await this.fromTimetable(async () => {
      const run = await this.findRun({ args, stop, now });
      const calls = await this.runCalls({ run });
      const vehicle = await this.runVehicle({ run, calls, now });
      return this.formatRun({ run, calls, now, vehicle });
    });
  }

  /** The planned calls of a run; the timetable may have been rebuilt since the run was found. */
  private async runCalls({ run }: RunCallsProps): Promise<StopCall[]> {
    const [calls = []] = await this.timetable.tripCalls({ routeId: run.routeId, runs: [run] });
    if (!calls.length) {
      throw new UserError("The timetable was just updated. Ask again.");
    }
    return calls;
  }

  /** Tool-facing representation of a run. */
  private formatRun({ run, calls, now, vehicle }: FormatRunProps): JsonObject {
    const route = this.gtfs.getRoute(run.routeId);
    const stops = calls.map((call) => this.gtfs.stopsById.get(call.stopId));
    const progress = followRun({ calls, stops, vehicle: vehicle.vehicle, now });
    const [first] = calls;
    const last = calls[calls.length - 1];
    const date = israelDate(first.time);
    const next = progress.stops.findIndex((stop) => !stop.passed);
    const formatted = calls.map((call, index) => {
      const stop = stops[index];
      const { expected, passed } = progress.stops[index];
      return compact({
        seq: call.stopSequence,
        stop_code: stop?.code,
        name: stop?.name,
        name_en: stop?.nameEn,
        city: stop?.city,
        planned: toIsraelHHMM(call.time),
        next_day: israelDate(call.time) === date ? undefined : true,
        expected: expected ? toIsraelHHMM(expected) : undefined,
        minutes: expected
          ? Math.max(0, Math.round(minutesBetween({ from: now, to: expected })))
          : undefined,
        passed: passed || undefined,
        ...this.callPlatform({ call, route }),
        drop_off_only: call.pickupType === 1 && index < calls.length - 1 ? true : undefined,
        boarding_only: call.dropOffType === 1 && index > 0 ? true : undefined,
      });
    });
    // Stops are numbered one by one: a gap is a stop the line's sample trip doesn't make.
    const incomplete = last.stopSequence - first.stopSequence + 1 > calls.length;
    const seenAt = this.formatLastSeen({
      seen: progress.lastSeen,
      vehicle: vehicle.vehicle,
      calls,
      stops,
      now,
    });
    return compact({
      line: route ? this.formatRoute(route) : { line_ref: run.routeId },
      date,
      departs: toIsraelHHMM(first.time),
      arrives: toIsraelHHMM(last.time),
      now: toIsraelIso(now),
      state: progress.state,
      trust: progress.estimated ? "estimated" : "planned",
      delay_minutes: progress.estimated ? seenAt?.delay_minutes : undefined,
      data_age_seconds: progress.estimated ? seenAt?.data_age_seconds : undefined,
      live_data_unavailable: vehicle.unavailable,
      last_seen: seenAt,
      next_stop: progress.state === "finished" ? undefined : formatted[next],
      stop_count: formatted.length,
      stops: formatted,
      source: progress.lastSeen
        ? "MOT GTFS planned timetable and vehicle positions recorded by Open Bus Stride"
        : "MOT GTFS planned timetable",
      note: this.tripNote({
        progress,
        unavailable: vehicle.unavailable === true,
        incomplete,
      }),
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

  /**
   * The newest position of each vehicle of a line. Up to half an hour back they
   * come from the positions kept on our server, like the stop board's; only a
   * longer look back asks Stride each time.
   */
  private async positionsOf({
    lineRef,
    minutesBack,
    now,
  }: VehiclesOfLineProps): Promise<StrideVehicleLocation[]> {
    if (minutesBack <= STORED_MINUTES) {
      return await this.vehicles.linePositions(lineRef);
    }
    const rows = await this.vehiclesCache.get({
      key: `veh:${lineRef}:${minutesBack}:${Math.floor(now.getTime() / 60_000)}`,
      loader: async () =>
        await this.stride.vehicleLocations({
          lineRef,
          sinceUtc: new Date(now.getTime() - minutesBack * 60_000),
          untilUtc: new Date(now.getTime() + 60_000),
          limit: 1000,
        }),
    });
    return this.latestPositions(rows);
  }

  /** The vehicles on the road for a line, each with the run it is on and where on it. */
  private async vehiclesOfLine(props: VehiclesOfLineProps): Promise<LineVehicle[]> {
    const { lineRef, minutesBack, now } = props;
    const found = await this.positionsOf(props);
    const recent = found.flatMap((position) => {
      const recordedAt = parseTimestamp(position.recorded_at_time);
      const age = recordedAt ? minutesBetween({ from: recordedAt, to: now }) : undefined;
      // A position "from the future" is a vehicle whose clock is off.
      return recordedAt && age !== undefined && age >= -1 && age <= minutesBack
        ? [{ position, recordedAt }]
        : [];
    });
    const unplaced = recent.map((vehicle) => ({ ...vehicle, calls: [], stops: [] }));
    try {
      const [origin] = await this.timetable.routePattern(lineRef);
      if (!origin || !recent.length) {
        return unplaced;
      }
      const departures = await this.routeStarts({
        routeId: lineRef,
        stopId: origin.stopId,
        serviceDate: israelDate(now),
      });
      const starts = departures.map((call) => call.time);
      const runs = recent.map(({ position }) => {
        const start = startOf({ position, starts });
        return departures.find((call) => call.time === start);
      });
      const known = runs.filter((run) => run !== undefined);
      const callsOfRuns = await this.timetable.tripCalls({ routeId: lineRef, runs: known });
      const callsByRun = new Map(known.map((run, index) => [run, callsOfRuns[index]]));
      return recent.flatMap((vehicle, index) => {
        const run = runs[index];
        const calls = (run && callsByRun.get(run)) ?? [];
        const end = calls.at(-1)?.time;
        // Its run is long over: a parked vehicle that still reports it.
        if (end && vehicle.recordedAt.getTime() > end.getTime() + FOLLOW_AFTER_MS) {
          return [];
        }
        const stops = calls.map((call) => this.gtfs.stopsById.get(call.stopId));
        const seen = lastSeen({ calls, stops, vehicle: vehicle.position });
        return [{ ...vehicle, start: calls[0]?.time, calls, stops, seen }];
      });
    } catch (error) {
      // Positions are worth showing while the timetable is still being indexed.
      if (error instanceof TimetableNotReadyError) {
        return unplaced;
      }
      throw error;
    }
  }

  /** One vehicle of a line: where it is, on which run, and how late. */
  private formatLineVehicle({ vehicle, now }: FormatLineVehicleProps): JsonObject {
    const { position, recordedAt, seen, calls, stops } = vehicle;
    const start = vehicle.start ?? parseTimestamp(position.siri_ride__scheduled_start_time);
    const stop = seen ? stops[seen.index] : undefined;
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
      trip_scheduled_start: start ? toIsraelHHMM(start) : undefined,
      trip_date: start ? israelDate(start) : undefined,
      ...(seen && stop
        ? {
            [seen.atStop ? "at_stop" : "after_stop"]: {
              seq: calls[seen.index].stopSequence,
              ...this.formatStopName(stop),
            },
          }
        : {}),
      delay_minutes: seen ? Math.round(seen.delayMs / 60_000) : undefined,
      recorded_at: toIsraelHHMM(recordedAt),
      age_minutes: Math.round(minutesBetween({ from: recordedAt, to: now })),
    });
  }

  /** get_line_vehicles */
  async getLineVehicles(args: GetLineVehiclesProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    const now = new Date();
    const minutesBack = Math.min(args.minutes_back ?? 20, 120);
    const lineRefs = [...new Set(args.line_ref.split(","))];
    const found = await Promise.all(
      lineRefs.map(async (lineRef) => await this.vehiclesOfLine({ lineRef, minutesBack, now })),
    );
    const route = this.gtfs.getRoute(args.line_ref);
    const vehicles = found
      .flat()
      // The one furthest along first: the run that started first.
      .toSorted((first, second) => (first.start?.getTime() ?? 0) - (second.start?.getTime() ?? 0))
      .map((vehicle) => this.formatLineVehicle({ vehicle, now }));
    return compact({
      line: route ? this.formatRoute(route) : { line_ref: args.line_ref },
      now: toIsraelIso(now),
      source: "MOT SIRI vehicle positions recorded by Open Bus Stride",
      count: vehicles.length,
      vehicles,
      note: "Positions are typically 2-15 minutes behind real time: say how old each one is (age_minutes). at_stop / after_stop is the stop the vehicle was at or had last left, and delay_minutes how late it was there. For a vehicle's whole run and when it reaches each stop, call get_trip with the line_ref, time = trip_scheduled_start and date = trip_date. For ETAs at one stop use get_stop_arrivals.",
    });
  }

  /** The runs that make one ride of a route, from the evening before a date to the morning after it, in time order. */
  private async ridesOf({ leg, date }: RidesOfLegProps): Promise<Ride[]> {
    return await this.rides.get({
      key: this.resultKey({ tool: "route_rides", args: { ...leg, date } }),
      loader: async () => await this.computeRides({ leg, date }),
    });
  }

  /** The runs that make one ride of a route, uncached. */
  private async computeRides({ leg, date }: RidesOfLegProps): Promise<Ride[]> {
    const stop = this.requireStop(leg.from_stop);
    const target = this.requireTarget({ stopCode: leg.from_stop, toStop: leg.to_stop });
    const midnight = israelLocalToUtc({ date }).getTime();
    const from = new Date(midnight - ROUTE_HOURS_BEFORE * 3_600_000);
    const to = new Date(midnight + ROUTE_HOURS_AFTER * 3_600_000);
    const filter = parseLineFilter({ line: leg.line, lineRef: leg.line_ref });
    const calls = await this.stopCalls({
      stop,
      query: async (stopId) => await this.timetable.callsBetween({ stopId, from, to }),
    });
    const wanted = calls.filter(
      (call) =>
        this.matchesLine({ call, filter }) &&
        (leg.mode === undefined || this.gtfs.getRoute(call.routeId)?.mode === leg.mode),
    );
    const continuing = await this.continuingTo({ calls: wanted, target });
    return [...continuing].map(([on, off]) => ({
      on,
      off,
      leaves: minuteOf(on.time),
      arrives: minuteOf(off.time),
    }));
  }

  /** A way as the caller planned it, with the timetable's runs for each ride. */
  private async planWay({ legs, date }: PlanWayProps): Promise<WayPlan> {
    const stages: Stage[] = [];
    let walkMinutes = 0;
    for (const leg of legs) {
      if (isWalk(leg)) {
        walkMinutes += leg.walk_minutes;
      } else {
        stages.push({ walkMinutes, rides: await this.ridesOf({ leg, date }) });
        walkMinutes = 0;
      }
    }
    if (!stages.length) {
      throw new UserError("Each way needs at least one ride: a leg with from_stop and to_stop.");
    }
    return { stages, walkAfter: walkMinutes };
  }

  /** The runs of some lines whose vehicles reported lately, by trip, and how many lines gave no answer. */
  private async seenRuns({ rides, now }: LiveRidesProps): Promise<{
    runs: Map<string, SeenRun>;
    unread: number;
    newest?: Date;
  }> {
    const horizon = minuteOf(now) + WATCH_AHEAD_MINUTES;
    const soon = rides
      .filter((ride) => ride.leaves <= horizon && ride.arrives >= minuteOf(now) - STORED_MINUTES)
      .toSorted((first, second) => first.leaves - second.leaves);
    const lineRefs = [...new Set(soon.map((ride) => ride.on.routeId))].slice(0, MOST_WATCHED_LINES);
    const answers = await Promise.allSettled(
      lineRefs.map(
        async (lineRef) => await this.vehiclesOfLine({ lineRef, minutesBack: STORED_MINUTES, now }),
      ),
    );
    const vehicles = answers.flatMap((answer) =>
      answer.status === "fulfilled" ? answer.value : [],
    );
    const runs = new Map<string, SeenRun>();
    for (const { calls, stops, position } of vehicles) {
      if (calls.length) {
        runs.set(`${calls[0].trip}|${calls[0].serviceDate}`, { calls, stops, vehicle: position });
      }
    }
    return {
      runs,
      unread: answers.filter((answer) => answer.status === "rejected").length,
      newest: vehicles
        .map((vehicle) => vehicle.recordedAt)
        .toSorted((first, second) => second.getTime() - first.getTime())
        .at(0),
    };
  }

  /**
   * What the operators' own feed says at the stops where these rides are boarded
   * in the coming hour. Only MOT SIRI gives a run's planned time, which is what
   * tells its runs apart and names a cancelled one, so without it nothing is asked.
   */
  private async boardingVisits({ rides, now }: LiveRidesProps): Promise<Map<string, StopVisit[]>> {
    if (!this.realtime.providerNames.includes("siri")) {
      return new Map();
    }
    const hour = minuteOf(now) + 60;
    const codes = rides
      .filter((ride) => ride.leaves <= hour && ride.leaves >= minuteOf(now) - STORED_MINUTES)
      .flatMap((ride) => this.gtfs.stopsById.get(ride.on.stopId)?.code ?? []);
    const stopCodes = [...new Set(codes)];
    const answers = await Promise.allSettled(
      stopCodes.map(
        async (stopCode) => await this.realtime.getStopVisits({ stopCode, previewMinutes: 60 }),
      ),
    );
    return new Map(
      answers.flatMap((answer, index) =>
        answer.status === "fulfilled" ? [[stopCodes[index], answer.value.visits] as const] : [],
      ),
    );
  }

  /** What is known now of the rides that matter. Without live data, each is at its planned time. */
  private async liveRides({ rides, now }: LiveRidesProps): Promise<LiveRides> {
    const [seen, visits] = await Promise.all([
      this.seenRuns({ rides, now }),
      this.boardingVisits({ rides, now }),
    ]);
    const known = new Map<string, RideNow>();
    const timesOf = (ride: Ride): RideNow => {
      const run = seen.runs.get(`${ride.on.trip}|${ride.on.serviceDate}`);
      const code = this.gtfs.stopsById.get(ride.on.stopId)?.code;
      const visit = visitOf({ ride, visits: (code && visits.get(code)) || [] });
      if (!run && !visit) {
        return plannedNow(ride);
      }
      const key = rideKey(ride);
      const times = known.get(key) ?? rideNow({ ride, run, visit, now });
      known.set(key, times);
      return times;
    };
    return { timesOf, unread: seen.unread, newest: seen.newest };
  }

  /** The first ride of the departure to keep following, if the timetable still has it. */
  private takenRide({ plans, taken }: TakenRideOfProps): Ride | undefined {
    if (!taken) {
      return undefined;
    }
    const leaves = minuteOf(israelLocalToUtc({ date: taken.date, time: taken.time }));
    return plans[taken.way - 1]?.stages[0].rides.find((ride) => ride.leaves === leaves);
  }

  /** Tool-facing representation of a ride on the way, with the change to it. */
  private formatRide({ taken: { ride, now, change }, date }: FormatRideProps): JsonObject {
    const route = this.gtfs.getRoute(ride.on.routeId);
    const from = this.gtfs.stopsById.get(ride.on.stopId);
    const to = this.gtfs.stopsById.get(ride.off.stopId);
    const isSeen = now.trust === "live" || now.trust === "estimated";
    return compact({
      line: compact({
        line_ref: ride.on.routeId,
        line_number: route?.shortName,
        mode: route?.mode,
        operator: this.gtfs.agencyName(route?.agencyId),
        to: withCity({ name: route?.destinationName, city: route?.destinationCity }),
        to_en: this.englishPlace({ name: route?.destinationName, city: route?.destinationCity }),
      }),
      from_stop: from && this.formatStopName(from),
      to_stop: to && this.formatStopName(to),
      ...this.callPlatform({ call: ride.on, route }),
      date: otherDate({ minute: ride.leaves, date }),
      leaves: clockAt(ride.leaves),
      expected_leaves: isSeen ? clockAt(now.leaves) : undefined,
      arrives: clockAt(ride.arrives),
      expected_arrives: isSeen ? clockAt(now.arrives) : undefined,
      ride_minutes: ride.arrives - ride.leaves,
      stops: ride.off.stopSequence - ride.on.stopSequence,
      trust: now.trust,
      delay_minutes: now.delayMinutes,
      data_age_seconds: now.dataAgeSeconds,
      change:
        change &&
        compact({
          status: change.status,
          minutes: change.walkMinutes + change.spareMinutes,
          walk_minutes: change.walkMinutes,
          spare_minutes: change.spareMinutes,
          instead_of: change.instead === undefined ? undefined : clockAt(change.instead),
        }),
    });
  }

  /** Tool-facing representation of one departure of a way. */
  private formatWayRun({ run, plan, date, from }: FormatWayRunProps): JsonObject {
    const legs: JsonObject[] = run.rides.flatMap((taken, index) => {
      const walk = plan.stages[index].walkMinutes;
      const ride = this.formatRide({ taken, date });
      return walk ? [{ walk_minutes: walk }, ride] : [ride];
    });
    return compact({
      date: otherDate({ minute: run.leaves, date }),
      leaves: clockAt(run.leaves),
      arrives: clockAt(run.arrives),
      planned_arrives:
        run.plannedArrives === undefined || run.plannedArrives === run.arrives
          ? undefined
          : clockAt(run.plannedArrives),
      minutes: run.arrives - run.leaves,
      status: run.status,
      under_way: run.leaves < from ? true : undefined,
      changes: run.rides.length - 1,
      walk_minutes: run.walkMinutes,
      legs: plan.walkAfter ? [...legs, { walk_minutes: plan.walkAfter }] : legs,
    });
  }

  /** Why a way has no departure: a ride that nothing makes, or a last run already gone. */
  private noDeparturesNote({ legs, plan }: NoDeparturesNoteProps): string {
    const empty = plan.stages.findIndex((stage) => !stage.rides.length);
    const leg = legs.filter((candidate): candidate is RideLegArgs => !isWalk(candidate))[empty];
    if (!leg) {
      return "No departure on this way gets all the way there in the next day.";
    }
    const line = leg.line ?? leg.line_ref ?? leg.mode;
    return `Nothing${line ? ` on ${line}` : ""} is planned from stop ${leg.from_stop} to stop ${leg.to_stop} then. Check the stops and their side of the street with get_stop_schedule and to_stop.`;
  }

  /** Tool-facing representation of a way with its next departures. */
  private formatWay({ way, legs, plan, runs, date, from }: FormatWayProps): JsonObject {
    return compact({
      way,
      departures: runs.map((run) => this.formatWayRun({ run, plan, date, from })),
      problem: runs.length ? undefined : this.noDeparturesNote({ legs, plan }),
    });
  }

  /** Whether the live data can be relied on: that it didn't come, or how far it is behind. */
  private liveState({ live, ways, now }: LiveStateProps): JsonObject {
    const isLive = ways
      .flat()
      .some((run) =>
        run.rides.some((ride) => ride.now.trust === "live" || ride.now.trust === "estimated"),
      );
    const behind = live.newest ? Math.round(minutesBetween({ from: live.newest, to: now })) : 0;
    return {
      live_data_unavailable: !isLive && live.unread > 0 ? true : undefined,
      live_data_behind_minutes: !isLive && behind > BEHIND_MINUTES ? behind : undefined,
    };
  }

  /**
   * get_route_times: live times along routes that the caller planned. It chooses
   * no stop and no line: it only finds the runs that make each ride, one after
   * the other, and says what their vehicles do to the changes.
   */
  async getRouteTimes(args: GetRouteTimesProps): Promise<JsonObject> {
    await this.gtfs.ensureLoaded();
    await this.refreshStations();
    const now = new Date();
    const start = routeStart({ departAfter: args.depart_after, date: args.date, now });
    const from = minuteOf(start);
    const date = israelDate(start);
    const count = args.departures ?? 3;
    return await this.fromTimetable(async () => {
      const plans = await Promise.all(
        args.ways.map(async ({ legs }) => await this.planWay({ legs, date })),
      );
      const taken = this.takenRide({ plans, taken: args.taken });
      const asks = plans.map((plan, index) => ({
        plan,
        from,
        count,
        taken: index + 1 === args.taken?.way ? taken : undefined,
      }));
      const live = await this.liveRides({ rides: asks.flatMap(ridesToWatch), now });
      const ways = asks.map((ask) => nextRuns({ ...ask, timesOf: live.timesOf }));
      const compared = compareWays(ways);
      return compact({
        now: toIsraelIso(now),
        date,
        depart_after: start > now ? toIsraelHHMM(start) : undefined,
        ways: ways.map((runs, index) =>
          this.formatWay({
            way: index + 1,
            legs: args.ways[index].legs,
            plan: plans[index],
            runs,
            date,
            from,
          }),
        ),
        arrives_first: wayNumber(compared.arrivesFirst),
        fewest_changes: wayNumber(compared.fewestChanges),
        least_walking: wayNumber(compared.leastWalking),
        ...this.liveState({ live, ways, now }),
        source: "MOT GTFS planned timetable and vehicle positions recorded by Open Bus Stride",
        note: ways.some((runs) => runs.length)
          ? `${ROUTES_NOTE} ${TRUST_NOTE}`
          : ((await this.coverageNote(date)) ?? "None of these ways has a departure. See problem."),
      });
    });
  }

  /** get_service_alerts */
  async getServiceAlerts(args: GetServiceAlertsProps): Promise<JsonObject> {
    if (!this.alerts) {
      throw new UserError("Service alerts are not configured on this server.");
    }
    if (args.stop_code) {
      this.requireStop(args.stop_code);
    }
    await this.gtfs.ensureLoaded();
    const feed = await this.alerts.get();
    const alerts = new AlertFormatter(this.gtfs).format({
      alerts: feed.alerts,
      args,
      at: new Date(),
    });
    return compact({
      count: alerts.length,
      feed_time: feed.timestamp ? toIsraelIso(feed.timestamp) : undefined,
      alerts,
      source: "MOT service alerts (GTFS-Realtime)",
      hint: alerts.length
        ? "Alerts are published by the operators through the Ministry of Transport. An entry in 'affects' with both a line and a stop usually means that line does not stop there during the alert."
        : "No matching alerts right now. Check live ETAs with get_stop_arrivals.",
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
      planned_timetable: compact({
        source: "MOT GTFS feed (calendar, trips, stop_times)",
        ...this.timetable.status(),
      }),
      vehicle_history: { stride_url: this.config.strideUrl },
    };
  }
}
