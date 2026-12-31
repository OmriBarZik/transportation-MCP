import { parseTimestamp, toIsraelHHMM } from "../util/time.ts";
import { placeVehicle } from "../vehicle-place.ts";
import { StopNotFoundError } from "./realtime-errors.ts";
import { StridePositions, StrideSlowError, settleWithin } from "./stride-positions.ts";
import type { PatternStop, StopCall } from "./gtfs-timetable.types.ts";
import type {
  GetStopVisitsProps,
  RealtimeProvider,
  StopMonitoringResult,
  StopVisit,
} from "./realtime.types.ts";
import type {
  CachedSiriRoute,
  EstimateVisitProps,
  MatchCallProps,
  PatternIndexProps,
  MatchedCall,
  PlannedVisitsProps,
  StrideBehindNoteProps,
  StridePartNoteProps,
  StrideArrivalsProps,
} from "./stride-arrivals.types.ts";
import type { StrideLine } from "./stride-positions.types.ts";
import type { StrideVehicleLocation } from "./stride.types.ts";

/** Line ref → Stride line id hardly ever changes. */
const SIRI_ROUTE_TTL_MS = 6 * 3_600_000;
const MAX_SIRI_ROUTES = 20_000;
/** After a failed background refresh, the old ids are kept this long before it is tried again. */
const SIRI_ROUTE_RETRY_MS = 5 * 60_000;
/** Longest a request waits for the ids of lines never looked up. */
const COLD_WAIT_MS = 5000;
/** A bus this late at the stop is still matched to its planned call. */
const LATE_LOOKBACK_MS = 30 * 60_000;
/** Farthest a planned call can be from where the trip's start puts it, to match. */
const MATCH_TOLERANCE_MS = 20 * 60_000;
/** An estimate this far in the past still shows (as due now); an older one has passed. */
const PASSED_GRACE_MS = 60_000;

export const STRIDE_PROVIDER_LABEL =
  "Open Bus Stride (ETAs estimated from recorded vehicle positions)";

export const STRIDE_NOTE =
  "Estimated ETAs: the live feed is unavailable, so each ETA is the vehicle's last recorded GPS position (Open Bus Stride, usually 2-5 minutes old and up to 10 when Stride is slow, see recorded_at and data_age_seconds) plus the planned travel time from there. A line with no vehicle position in the last 10 minutes is listed at its planned times (trust: planned); other buses and trains that have not started their trip are not listed, so compare with get_stop_schedule.";

/**
 * The answer's note when no bus on the stop's lines has a position recent
 * enough to estimate from, so planned times are listed in their place.
 */
export function strideBehindNote({
  newestPosition,
  now,
  unavailable = false,
}: StrideBehindNoteProps): string {
  if (unavailable) {
    return "Live data is unavailable: Open Bus Stride did not answer in time. These are the planned timetable times (trust: planned), not live; buses and trains may run late or early, or not at all. Say so when answering.";
  }
  const why = newestPosition
    ? `Live data is behind: the newest vehicle position Open Bus Stride has for these lines is from ${toIsraelHHMM(newestPosition)}, ${Math.round((now.getTime() - newestPosition.getTime()) / 60_000)} minutes ago, too old to estimate from.`
    : "Live data is missing: no bus or train on these lines has reported a position to Open Bus Stride in the last 30 minutes.";
  return `${why} These are the planned timetable times (trust: planned), not live; buses and trains may run late or early, or not at all. Say so when answering.`;
}

/** The answer's note when Stride answered for some of the stop's lines and not for others. */
export function stridePartNote({ unread, lines }: StridePartNoteProps): string {
  return `${STRIDE_NOTE} Open Bus Stride did not answer for ${unread} of the ${lines} lines here, so those are at their planned times too, and may well be running late or early.`;
}

/** Newest position of each vehicle trip (rows come newest first). */
function latestPerTrip(rows: StrideVehicleLocation[]): StrideVehicleLocation[] {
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

/** Where in a line's sample trip the stop with this number is; -1 when it isn't there. */
function patternIndexOf({ pattern, stopSequence }: PatternIndexProps): number {
  for (let index = 0; index < pattern.length; index++) {
    if (pattern[index].stopSequence === stopSequence) {
      return index;
    }
  }
  return -1;
}

/**
 * The planned call at the stop that a trip starting at `start` makes: the
 * call nearest to where the line's sample trip puts it.
 */
export function matchCall({ calls, pattern, start }: MatchCallProps): MatchedCall | undefined {
  let best: MatchedCall | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const call of calls) {
    const patternIndex = patternIndexOf({ pattern, stopSequence: call.stopSequence });
    if (patternIndex < 0) {
      continue;
    }
    const expected = start.getTime() + pattern[patternIndex].secondsFromStart * 1000;
    const distance = Math.abs(call.time.getTime() - expected);
    if (distance <= MATCH_TOLERANCE_MS && distance < bestDistance) {
      best = { call, patternIndex };
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Live arrivals estimated from Open Bus Stride, the fallback when curlbus
 * (and MOT SIRI) cannot answer. Stride records the SIRI vehicle positions, not
 * the operators' ETAs, so for each vehicle on a line that serves the stop:
 * find where it is on the line (at a stop, or part of the way to the next),
 * and add the planned time from there to the stop, scaled to its own trip's timetable.
 *
 * The lines' Stride ids are kept for hours and refreshed in the background;
 * their positions come from `StridePositions`, which keeps them on our server
 * and reads them again in the background, so a request waits on Stride only
 * for a line it has never seen (or for at most a few seconds).
 */
export class StrideArrivalsProvider implements RealtimeProvider {
  readonly name = "stride";
  private readonly options: StrideArrivalsProps;
  private readonly now: () => Date;
  private readonly siriRouteTtlMs: number;
  private readonly coldWaitMs: number;
  private readonly positions: Pick<StridePositions, "recent" | "newest" | "held" | "unread">;
  private readonly siriRouteIds = new Map<string, CachedSiriRoute>();
  /** Line refs whose ids are being looked up again in the background. */
  private readonly refreshingSiriRoutes = new Set<string>();

  constructor(options: StrideArrivalsProps) {
    this.options = options;
    this.now = options.now ?? (() => new Date());
    this.siriRouteTtlMs = options.siriRouteTtlMs ?? SIRI_ROUTE_TTL_MS;
    this.coldWaitMs = options.coldWaitMs ?? COLD_WAIT_MS;
    this.positions =
      options.positions ?? new StridePositions({ stride: options.stride, now: this.now });
  }

  /**
   * Estimated arrivals at a stop in the next `previewMinutes`, worked out
   * against the current time from the positions the store holds. With
   * `lineRefs`, only those lines' positions are read.
   */
  async getStopVisits({
    stopCode,
    previewMinutes,
    lineRefs,
  }: GetStopVisitsProps): Promise<StopMonitoringResult> {
    const { gtfs, timetable } = this.options;
    const stopIds = gtfs.stopIds(stopCode);
    if (stopIds.length === 0) {
      throw new StopNotFoundError(`Unknown stop code ${stopCode}`);
    }
    const now = this.now();
    const from = new Date(now.getTime() - LATE_LOOKBACK_MS);
    const to = new Date(now.getTime() + previewMinutes * 60_000);
    const calls = (
      await Promise.all(
        stopIds.map(async (stopId) => await timetable.callsBetween({ stopId, from, to })),
      )
    )
      .flat()
      .filter((call) => !lineRefs || lineRefs.includes(call.routeId));
    const callsByRoute = new Map<string, StopCall[]>();
    for (const call of calls) {
      const list = callsByRoute.get(call.routeId) ?? [];
      list.push(call);
      callsByRoute.set(call.routeId, list);
    }
    const empty = { stopCode, visits: [], responseTime: now, provider: STRIDE_PROVIDER_LABEL };
    let lines: StrideLine[];
    let rows: StrideVehicleLocation[];
    try {
      lines = await this.lookUpSiriRoutes([...callsByRoute.keys()]);
      rows = await this.positions.recent(lines);
    } catch {
      // Stride is slow or failing, and we have read none of these lines: the timetable, marked as such.
      const planned = this.plannedVisits({ stopCode, calls, now, previewMinutes });
      return {
        ...empty,
        visits: planned,
        note: strideBehindNote({ now, unavailable: true }),
        liveBehind: { unavailable: true },
      };
    }
    const tracked = new Set(rows.map((row) => String(row.siri_route__line_ref)));
    // Lines with no recent position at all (Stride far behind, or nothing tracked) show their timetable.
    const planned = this.plannedVisits({
      stopCode,
      calls: calls.filter((call) => !tracked.has(call.routeId)),
      now,
      previewMinutes,
    });
    // Lines whose ids or positions Stride did not give us. That they have no vehicle proves nothing.
    const unread = callsByRoute.size - lines.length + this.positions.unread(lines);
    if (rows.length === 0) {
      const newestPosition = this.positions.newest(lines);
      const unknownToStride = lines.filter((line) => line.siriRouteIds.length === 0).length;
      const nothingRead = unread > 0 && unread === callsByRoute.size - unknownToStride;
      if (nothingRead || (unread > 0 && !newestPosition)) {
        return {
          ...empty,
          visits: planned,
          note: strideBehindNote({ now, unavailable: true }),
          liveBehind: { unavailable: true },
        };
      }
      return {
        ...empty,
        visits: planned,
        responseTime: newestPosition ?? now,
        note: planned.length > 0 ? strideBehindNote({ newestPosition, now }) : STRIDE_NOTE,
        liveBehind: planned.length > 0 ? { newestPosition } : undefined,
      };
    }
    const patterns = new Map<string, PatternStop[]>();
    const visits: StopVisit[] = [];
    let newest: Date | undefined;
    for (const location of latestPerTrip(rows)) {
      const lineRef = String(location.siri_route__line_ref);
      const routeCalls = callsByRoute.get(lineRef);
      if (!routeCalls) {
        continue;
      }
      let pattern = patterns.get(lineRef);
      if (!pattern) {
        pattern = await timetable.routePattern(lineRef);
        patterns.set(lineRef, pattern);
      }
      const visit = this.estimateVisit({
        stopCode,
        location,
        calls: routeCalls,
        pattern,
        now,
        previewMinutes,
      });
      if (visit) {
        visits.push(visit);
        if (visit.recordedAt && (!newest || visit.recordedAt > newest)) {
          newest = visit.recordedAt;
        }
      }
    }
    visits.push(...planned);
    visits.sort(
      (first, second) =>
        (first.expectedArrival?.getTime() ?? 0) - (second.expectedArrival?.getTime() ?? 0),
    );
    return {
      ...empty,
      visits,
      responseTime: newest ?? now,
      note: unread > 0 ? stridePartNote({ unread, lines: callsByRoute.size }) : STRIDE_NOTE,
    };
  }

  /**
   * The planned calls at the stop from now to the end of the window that
   * riders can board, as visits with no vehicle (so their trust is planned).
   */
  private plannedVisits({ stopCode, calls, now, previewMinutes }: PlannedVisitsProps): StopVisit[] {
    const until = now.getTime() + previewMinutes * 60_000;
    return calls
      .filter(
        (call) =>
          call.pickupType !== 1 &&
          call.time.getTime() >= now.getTime() &&
          call.time.getTime() <= until,
      )
      .toSorted((first, second) => first.time.getTime() - second.time.getTime())
      .map((call) => ({
        stopCode,
        lineNumber: this.options.gtfs.getRoute(call.routeId)?.shortName,
        lineRef: call.routeId,
        expectedArrival: call.time,
        fromTimetable: true,
      }));
  }

  /** One vehicle's estimated arrival, or undefined when it passed the stop or can't be placed. */
  private estimateVisit({
    stopCode,
    location,
    calls,
    pattern,
    now,
    previewMinutes,
  }: EstimateVisitProps): StopVisit | undefined {
    const start = parseTimestamp(location.siri_ride__scheduled_start_time);
    const recordedAt = parseTimestamp(location.recorded_at_time);
    // Some vehicles report a clock hours off; a position "from the future" says nothing.
    if (
      !start ||
      !recordedAt ||
      recordedAt.getTime() > now.getTime() + 60_000 ||
      pattern.length === 0
    ) {
      return undefined;
    }
    const matched = matchCall({ calls, pattern, start });
    if (!matched) {
      return undefined;
    }
    const position = { lat: location.lat, lon: location.lon };
    const place = placeVehicle({
      points: pattern.map((patternStop) => {
        const stop = this.options.gtfs.stopsById.get(patternStop.stopId);
        return stop && { lat: stop.lat, lon: stop.lon, seconds: patternStop.secondsFromStart };
      }),
      position,
      elapsedSeconds: (recordedAt.getTime() - start.getTime()) / 1000,
    });
    // A bus not past its first leg before its start time leaves at its start time.
    const waiting = place?.index === 0 && recordedAt < start;
    const sampleToStop = pattern[matched.patternIndex].secondsFromStart * 1000;
    const sampleToHere = place && !waiting ? place.seconds * 1000 : 0;
    if (!place || sampleToHere > sampleToStop) {
      return undefined;
    }
    // The sample trip may run faster or slower than this one (rush hour): scale to this trip's timetable.
    const tripToStop = matched.call.time.getTime() - start.getTime();
    const scale = sampleToStop > 0 ? Math.min(2, Math.max(0.5, tripToStop / sampleToStop)) : 1;
    const leaves = waiting ? start.getTime() : recordedAt.getTime();
    const estimated = leaves + (sampleToStop - sampleToHere) * scale;
    // Its position is minutes old: a bus whose estimate has passed has most likely
    // reached the stop since, so it is left out rather than shown as due now.
    if (estimated < now.getTime() - PASSED_GRACE_MS) {
      return undefined;
    }
    const expected = new Date(Math.max(estimated, now.getTime()));
    if (expected.getTime() > now.getTime() + previewMinutes * 60_000) {
      return undefined;
    }
    const route = this.options.gtfs.getRoute(String(location.siri_route__line_ref));
    return {
      stopCode,
      lineNumber: route?.shortName,
      lineRef: String(location.siri_route__line_ref),
      operatorRef: String(location.siri_route__operator_ref),
      expectedArrival: expected,
      aimedArrival: matched.call.time,
      originAimedDeparture: start,
      vehicleRef: location.siri_ride__vehicle_ref,
      vehicleLocation: position,
      tripRef: location.siri_ride__journey_ref,
      recordedAt,
    };
  }

  /**
   * The newest position of each trip on a line that the store holds, up to 30
   * minutes old. That is older than an arrival can be estimated from, so the
   * caller looks at each one's age. Throws when it holds none because Stride
   * is slow or failing, so that never reads as a line with no vehicles.
   */
  async linePositions(lineRef: string): Promise<StrideVehicleLocation[]> {
    const lines = await this.lookUpSiriRoutes([lineRef]);
    await this.positions.recent(lines);
    const held = this.positions.held(lines);
    if (held.length === 0 && this.positions.unread(lines) > 0) {
      throw new Error("Open Bus Stride has not answered for this line in the last 10 minutes");
    }
    return latestPerTrip(held);
  }

  /**
   * Stride's ids for these line refs. Ids we know are used at once, even after
   * they expire: an expired id is refreshed in the background, so only a line
   * we have never looked up waits for Stride. When that lookup fails, the
   * lines we do know are returned without the others; it throws when we know none.
   */
  private async lookUpSiriRoutes(lineRefs: string[]): Promise<StrideLine[]> {
    const now = this.now().getTime();
    const unknown = lineRefs.filter((ref) => !this.siriRouteIds.has(ref));
    const expired = lineRefs.filter(
      (ref) =>
        (this.siriRouteIds.get(ref)?.expires ?? Number.POSITIVE_INFINITY) <= now &&
        !this.refreshingSiriRoutes.has(ref),
    );
    if (expired.length > 0) {
      void this.refreshSiriRoutes(expired);
    }
    if (unknown.length > 0) {
      // A slow Stride doesn't hold the request past the cold wait; the lookup goes on and fills the cache.
      const loading = this.loadSiriRoutes(unknown);
      const settled = await settleWithin({ promise: loading, ms: this.coldWaitMs });
      if (!lineRefs.some((ref) => this.siriRouteIds.has(ref))) {
        if (!settled) {
          throw new StrideSlowError(this.coldWaitMs);
        }
        // Settled: rethrows when the lookup failed.
        await loading;
      }
    }
    return lineRefs.flatMap((ref) => {
      const known = this.siriRouteIds.get(ref);
      return known ? [{ lineRef: ref, siriRouteIds: known.ids }] : [];
    });
  }

  /** Look the ids of known lines up again; on failure keep the old ones and try again later. */
  private async refreshSiriRoutes(lineRefs: string[]): Promise<void> {
    for (const ref of lineRefs) {
      this.refreshingSiriRoutes.add(ref);
    }
    try {
      await this.loadSiriRoutes(lineRefs);
    } catch {
      // Stride is slow or down: the ids we have are still right, so keep them a while longer.
      const retry = this.now().getTime() + SIRI_ROUTE_RETRY_MS;
      for (const ref of lineRefs) {
        const known = this.siriRouteIds.get(ref);
        if (known) {
          this.siriRouteIds.set(ref, { ids: known.ids, expires: retry });
        }
      }
    } finally {
      for (const ref of lineRefs) {
        this.refreshingSiriRoutes.delete(ref);
      }
    }
  }

  /** One Stride call for these line refs' ids, stored with their expiry. */
  private async loadSiriRoutes(lineRefs: string[]): Promise<void> {
    const rows = await this.options.stride.siriRoutes(lineRefs);
    const now = this.now().getTime();
    if (this.siriRouteIds.size + lineRefs.length > MAX_SIRI_ROUTES) {
      this.siriRouteIds.clear();
    }
    const idsByRef = Map.groupBy(rows, (row) => String(row.line_ref));
    for (const ref of lineRefs) {
      const ids = (idsByRef.get(ref) ?? []).map((row) => row.id);
      this.siriRouteIds.set(ref, { ids, expires: now + this.siriRouteTtlMs });
    }
  }
}
