import type { StrideVehicleLocation } from "./stride.types.ts";
import type {
  FetchLinesProps,
  LineState,
  RememberProps,
  SettleWithinProps,
  StoreRowsProps,
  StrideLine,
  StridePositionsProps,
} from "./stride-positions.types.ts";

/** Stride records one position per vehicle per minute: reading a line more often brings nothing new. */
export const POLL_INTERVAL_MS = 60_000;
/** Positions read this recently are used without asking Stride again. */
const FRESH_MS = 90_000;
/** A line nobody asked about for this long is no longer read in the background, and is forgotten. */
const HOT_MS = 15 * 60_000;
/** Oldest position used for an estimate. Stride is usually 2–5 minutes behind, sometimes more. */
export const MAX_POSITION_AGE_MS = 10 * 60_000;
/**
 * How far back positions are read and kept: older than an estimate can use,
 * so the store can still say how far behind Stride is when it lags.
 */
const LOOKBACK_MS = 30 * 60_000;
/** Longest a request waits for newer positions when older ones can answer it. */
const WAIT_MS = 2500;
/** Longest a request waits for a line it has never read; the read goes on and fills the store. */
const COLD_WAIT_MS = 5000;
/** Lines read in one Stride call, so the newest positions of all of them fit in its row limit. */
const LINES_PER_CALL = 20;
/** Rows asked for per call, newest first: at least ten minutes of every vehicle on twenty lines. */
const ROWS_PER_CALL = 2000;
/** Most lines held; the one asked about longest ago goes first. */
const MAX_LINES = 2000;

/** Stride did not answer within the wait for a line never read (the read goes on). */
export class StrideSlowError extends Error {
  constructor(ms: number) {
    super(`Open Bus Stride did not answer within ${ms} ms`);
  }
}

/** The key of one vehicle trip. */
function tripKey(row: StrideVehicleLocation): string {
  return `${row.siri_ride__journey_ref}|${row.siri_ride__vehicle_ref}`;
}

/** True when the promise settled (either way) within `ms`; it is never rejected from here. */
export async function settleWithin({ promise, ms }: SettleWithinProps): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const settled = (async (): Promise<boolean> => {
    try {
      await promise;
    } catch {
      // The caller looks at the store, not at this result.
    }
    return true;
  })();
  try {
    return await Promise.race([settled, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Vehicle positions kept on our server, so a slow or failing Stride does not
 * hold up the stop board. For each line someone asked about, it keeps the
 * newest position of every trip (30 minutes back, though only the last 10
 * are used for estimates), reads the line again from Stride once a
 * minute in the background for 15 minutes after the last ask, and answers:
 *
 *  - at once, from positions read in the last 90 seconds;
 *  - else after at most 2.5 seconds, with whatever is newest by then: newer
 *    positions when Stride answers in time, the ones it already has when not
 *    (Stride's answer still updates the store when it comes);
 *  - for a line it has never read, once Stride answers, or fails, or after
 *    5 seconds with `StrideSlowError` (the read goes on and fills the store).
 *
 * It holds positions, never finished arrivals: the caller works out every
 * estimate again against the current time, and each position keeps its own
 * `recorded_at_time`, so an older one shows as older.
 */
export class StridePositions {
  private readonly options: StridePositionsProps;
  private readonly now: () => Date;
  private readonly pollIntervalMs: number;
  private readonly waitMs: number;
  private readonly coldWaitMs: number;
  private readonly lines = new Map<string, LineState>();
  /** Reads in progress, by line ref. */
  private readonly inFlight = new Map<string, Promise<void>>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: StridePositionsProps) {
    this.options = options;
    this.now = options.now ?? (() => new Date());
    this.pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
    this.waitMs = options.waitMs ?? WAIT_MS;
    this.coldWaitMs = options.coldWaitMs ?? COLD_WAIT_MS;
  }

  /** Lines held now (status, tests). */
  get size(): number {
    return this.lines.size;
  }

  /**
   * The newest position of each trip on these lines, no older than ten
   * minutes. Throws only when a line was never read and Stride fails or is
   * slower than the cold wait.
   */
  async recent(lines: StrideLine[]): Promise<StrideVehicleLocation[]> {
    const asked = lines.filter((line) => line.siriRouteIds.length > 0);
    const now = this.now().getTime();
    for (const line of asked) {
      this.remember({ line, now });
    }
    const stale = asked.filter(
      (line) => (this.lines.get(line.lineRef)?.fetchedAt ?? 0) <= now - FRESH_MS,
    );
    if (stale.length > 0) {
      const neverRead = stale.some((line) => this.lines.get(line.lineRef)?.fetchedAt === 0);
      const reading = this.read({ lines: stale, now });
      if (neverRead) {
        if (!(await settleWithin({ promise: reading, ms: this.coldWaitMs }))) {
          throw new StrideSlowError(this.coldWaitMs);
        }
        // Settled: rethrows when the read failed.
        await reading;
      } else {
        await settleWithin({ promise: reading, ms: this.waitMs });
      }
    }
    this.schedule();
    const oldest = this.now().getTime() - MAX_POSITION_AGE_MS;
    const recent: StrideVehicleLocation[] = [];
    for (const line of asked) {
      for (const row of this.lines.get(line.lineRef)?.trips.values() ?? []) {
        if (Date.parse(row.recorded_at_time) >= oldest) {
          recent.push(row);
        }
      }
    }
    return recent;
  }

  /**
   * When the newest position the store holds for these lines was recorded,
   * up to 30 minutes back (also older than an estimate can use); undefined
   * when none of them reported in that time.
   */
  newest(lines: StrideLine[]): Date | undefined {
    let newest: number | undefined;
    for (const line of lines) {
      for (const row of this.lines.get(line.lineRef)?.trips.values() ?? []) {
        const recorded = Date.parse(row.recorded_at_time);
        if (Number.isFinite(recorded) && (newest === undefined || recorded > newest)) {
          newest = recorded;
        }
      }
    }
    return newest === undefined ? undefined : new Date(newest);
  }

  /** Every position the store holds for these lines, up to 30 minutes old: the newest of each trip. */
  held(lines: StrideLine[]): StrideVehicleLocation[] {
    return lines.flatMap((line) => [...(this.lines.get(line.lineRef)?.trips.values() ?? [])]);
  }

  /**
   * Read the lines asked about lately that were not read in the last
   * interval, and forget the ones nobody asked about for 15 minutes.
   */
  async poll(): Promise<void> {
    const now = this.now().getTime();
    for (const [lineRef, state] of this.lines) {
      if (state.askedAt <= now - HOT_MS) {
        this.lines.delete(lineRef);
      }
    }
    const due = [...this.lines.entries()]
      .filter(([, state]) => state.fetchedAt <= now - this.pollIntervalMs / 2)
      .map(([lineRef, state]) => ({ lineRef, siriRouteIds: state.siriRouteIds }));
    if (due.length > 0) {
      try {
        await this.read({ lines: due, now });
      } catch {
        // Counted by the outside-call metrics and rests; the next poll tries again.
      }
    }
  }

  /** Note that a line was asked for (and its current Stride ids), making room if needed. */
  private remember({ line, now }: RememberProps): void {
    const state = this.lines.get(line.lineRef);
    if (state) {
      state.askedAt = now;
      state.siriRouteIds = line.siriRouteIds;
      // Most recently asked last, so the first entry is the one to drop.
      this.lines.delete(line.lineRef);
      this.lines.set(line.lineRef, state);
      return;
    }
    if (this.lines.size >= MAX_LINES) {
      const first = this.lines.keys().next();
      if (!first.done) {
        this.lines.delete(first.value);
      }
    }
    this.lines.set(line.lineRef, {
      trips: new Map(),
      fetchedAt: 0,
      askedAt: now,
      siriRouteIds: line.siriRouteIds,
    });
  }

  /**
   * Read these lines from Stride, joining a read already in progress for a
   * line rather than asking twice. Settles when every line's read did.
   */
  private async read({ lines, now }: FetchLinesProps): Promise<void> {
    const waiting: Promise<void>[] = [];
    const missing: StrideLine[] = [];
    for (const line of lines) {
      const current = this.inFlight.get(line.lineRef);
      if (current) {
        waiting.push(current);
      } else {
        missing.push(line);
      }
    }
    for (let start = 0; start < missing.length; start += LINES_PER_CALL) {
      const chunk = missing.slice(start, start + LINES_PER_CALL);
      const call = this.fetchLines({ lines: chunk, now });
      for (const line of chunk) {
        this.inFlight.set(line.lineRef, call);
      }
      waiting.push(call);
    }
    await Promise.all(waiting);
  }

  /** One Stride call for these lines' last 30 minutes of positions, stored as they come. */
  private async fetchLines({ lines, now }: FetchLinesProps): Promise<void> {
    try {
      const rows = await this.options.stride.recentLocations({
        siriRouteIds: lines.flatMap((line) => line.siriRouteIds),
        sinceUtc: new Date(now - LOOKBACK_MS),
        untilUtc: new Date(now),
        limit: ROWS_PER_CALL,
      });
      this.storeRows({ lines, rows, now });
    } finally {
      for (const line of lines) {
        this.inFlight.delete(line.lineRef);
      }
    }
  }

  /** Keep the newest position of each trip, drop positions older than 30 minutes. */
  private storeRows({ lines, rows, now }: StoreRowsProps): void {
    const oldest = now - LOOKBACK_MS;
    for (const line of lines) {
      const state = this.lines.get(line.lineRef);
      if (!state) {
        continue;
      }
      for (const row of rows) {
        if (String(row.siri_route__line_ref) !== line.lineRef) {
          continue;
        }
        const key = tripKey(row);
        const current = state.trips.get(key);
        if (!current || row.recorded_at_time > current.recorded_at_time) {
          state.trips.set(key, row);
        }
      }
      for (const [key, row] of state.trips) {
        if (Date.parse(row.recorded_at_time) < oldest) {
          state.trips.delete(key);
        }
      }
      state.fetchedAt = now;
    }
  }

  /** Keep the background reads going while some line is still asked about. */
  private schedule(): void {
    if (this.pollIntervalMs <= 0 || this.timer || this.lines.size === 0) {
      return;
    }
    this.timer = setTimeout(() => {
      void this.tick();
    }, this.pollIntervalMs);
    // Never keeps the process alive by itself (shutdown, tests).
    this.timer.unref();
  }

  /** One background round, then the next one if anything is still asked about. */
  private async tick(): Promise<void> {
    this.timer = undefined;
    await this.poll();
    this.schedule();
  }
}
