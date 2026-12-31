import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { toIsraelHHMM } from "./time.ts";
import type {
  ObserveProps,
  ProviderRestingErrorProps,
  ProviderRestsProps,
  RestReason,
  RetryAfterMsProps,
  ServiceRest,
  StartProps,
} from "./rest.types.ts";

/** First rest after a refusal (403, 429); each one in a row doubles it. */
export const REFUSED_REST_MS = 5 * 60_000;
/** First rest after `FAILURES_BEFORE_REST` failures in a row; each one in a row doubles it. */
export const FAILING_REST_MS = 60_000;
export const FAILURES_BEFORE_REST = 3;
/** Longest rest, also for a Retry-After that asks for more. */
export const MAX_REST_MS = 60 * 60_000;
const MAX_FAILING_REST_MS = 15 * 60_000;

/** Statuses that mean "stop asking for now". */
const REFUSED_STATUSES = new Set([403, 429]);

/** A call not sent because its service is resting. */
export class ProviderRestingError extends Error {
  readonly service: string;
  readonly until: number;
  readonly reason: RestReason;

  constructor({ service, until, reason }: ProviderRestingErrorProps) {
    super(
      `${service} is resting after it ${reason === "refused" ? "refused our requests" : "kept failing"}; asking it again after ${toIsraelHHMM(new Date(until))}`,
    );
    this.service = service;
    this.until = until;
    this.reason = reason;
  }
}

/** Milliseconds a Retry-After header asks for (seconds or an HTTP date), or undefined. */
export function retryAfterMs({ value, now }: RetryAfterMsProps): number | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/**
 * A quiet time for each outside service that refuses us or keeps failing, so
 * we stop adding to whatever made it refuse and answer at once (from a fallback,
 * or with a clear error) instead of waiting on it.
 *
 * - 403 or 429: rest 5 minutes, then 10, 20… up to an hour, or as long as its
 *   Retry-After asks (up to an hour).
 * - 3 failures in a row (5xx, timeout, no answer): rest 1 minute, then 2, 4…
 *   up to 15 minutes; a 503 with Retry-After rests as long as it asks.
 * - Any other answer (2xx, 3xx, a 404 or other 4xx) ends the streak.
 *
 * When a rest ends, the next call goes out as a probe: if it fails the same
 * way, even once, the next rest is twice as long.
 *
 * Calls sent before a rest began may still fail during it. They belong to the
 * trouble that started it, so they never double it or cut it short.
 */
export class ProviderRests {
  private readonly services = new Map<string, ServiceRest>();
  private readonly now: () => number;
  private readonly logger: Logger;

  constructor({ now = Date.now, logger = silentLogger() }: ProviderRestsProps = {}) {
    this.now = now;
    this.logger = logger;
  }

  /** Throw `ProviderRestingError` when the service is resting. */
  check(service: string): void {
    const rest = this.services.get(service);
    if (rest?.reason && rest.until > this.now()) {
      throw new ProviderRestingError({ service, until: rest.until, reason: rest.reason });
    }
  }

  /** Learn from one call's result: start, lengthen or end a rest. */
  observe({ service, status, retryAfter }: ObserveProps): void {
    const now = this.now();
    const rest = this.services.get(service) ?? { until: 0, streak: 0, failures: 0 };
    const asked = retryAfterMs({ value: retryAfter, now });
    const resting = rest.until > now ? rest.reason : undefined;
    if (status !== undefined && REFUSED_STATUSES.has(status)) {
      if (resting !== "refused") {
        this.start({ service, rest, reason: "refused", now, asked });
      }
      return;
    }
    const failed = status === undefined || status >= 500;
    if (!failed) {
      if (rest.reason) {
        this.logger.info("outside service answers again", { service });
      }
      this.services.delete(service);
      return;
    }
    if (resting) {
      return;
    }
    rest.failures++;
    // Still "failing" here: its rest ended and nothing has answered since, so this was the probe.
    const probe = rest.reason === "failing";
    if (probe || rest.failures >= FAILURES_BEFORE_REST || (status === 503 && asked !== undefined)) {
      this.start({ service, rest, reason: "failing", now, asked });
    } else {
      this.services.set(service, rest);
    }
  }

  /** Put a service to rest, twice as long as its last rest of the same reason. */
  private start({ service, rest, reason, now, asked }: StartProps): void {
    const streak = rest.reason === reason ? rest.streak + 1 : 1;
    const base = reason === "refused" ? REFUSED_REST_MS : FAILING_REST_MS;
    const cap = reason === "refused" ? MAX_REST_MS : MAX_FAILING_REST_MS;
    const grown = Math.min(cap, base * 2 ** (streak - 1));
    const length = asked === undefined ? grown : Math.min(MAX_REST_MS, Math.max(asked, 1000));
    const until = Math.max(rest.until, now + length);
    this.services.set(service, { until, reason, streak, failures: 0 });
    this.logger.warn("outside service resting", {
      service,
      reason,
      seconds: Math.round((until - now) / 1000),
      retryAfter: asked !== undefined,
    });
  }
}

let current = new ProviderRests();

/** The rests every `fetchWithTimeout` call goes through. */
export function providerRests(): ProviderRests {
  return current;
}

/** Replace them: at startup (with the server's logger) and in tests. */
export function useProviderRests(rests: ProviderRests): void {
  current = rests;
}
