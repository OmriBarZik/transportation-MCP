import type { Logger } from "@transit/logger";

/** Why a service is resting: it refused us (403, 429), or kept failing (5xx, timeouts, no answer). */
export type RestReason = "refused" | "failing";

/** One service's state: when it may be asked again, and how many rests in a row it has had. */
export type ServiceRest = {
  until: number;
  reason?: RestReason;
  /** Rests in a row of the current reason; each doubles the next one. */
  streak: number;
  /** Failures in a row since the last answer (only `failing` counts these). */
  failures: number;
};

export type ProviderRestsProps = {
  /** The clock, in ms (tests). */
  now?: () => number;
  logger?: Logger;
};

export type ObserveProps = {
  service: string;
  /** The answer's status; undefined when there was no answer (timeout, network). */
  status?: number;
  /** The answer's Retry-After header, if any. */
  retryAfter?: string | null;
};

export type ProviderRestingErrorProps = { service: string; until: number; reason: RestReason };

export type RetryAfterMsProps = { value: string | null | undefined; now: number };

export type StartProps = {
  service: string;
  rest: ServiceRest;
  reason: RestReason;
  now: number;
  /** What the service's Retry-After asked for, in ms. */
  asked: number | undefined;
};
