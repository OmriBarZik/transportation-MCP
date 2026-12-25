import type { Counter } from "./metrics.types.ts";

/**
 * How a call to an outside service ended: `ok` (a 2xx or 3xx answer),
 * `http_error` (any other status), `timeout`, `network_error` (no answer:
 * DNS, refused connection, TLS, reset), or `resting` (not sent: the service
 * is in a quiet time after refusing us or failing).
 */
export type UpstreamOutcome = "ok" | "http_error" | "timeout" | "network_error" | "resting";

/**
 * Which outside service, and which of its endpoints, a call went to. Both are
 * fixed strings in the code: a route template (`/stops/:code`), never a URL
 * with ids, a stop code, a key or anything a request brings in.
 */
export type UpstreamTarget = { service: string; endpoint: string };

/** One or more finished calls to the same target with the same result. */
export type UpstreamCall = UpstreamTarget & {
  outcome: UpstreamOutcome;
  /** The HTTP status as a string, or `none` when there was no answer. */
  status: string;
  /** Seconds until the answer's headers (or the failure), summed over `count` calls. */
  seconds: number;
  /** Calls this stands for; default 1. */
  count?: number;
};

/** Counts calls to outside services (see `createUpstreamRecorder`). */
export type UpstreamRecorder = { record(call: UpstreamCall): void };

export type UpstreamCounters = { calls: Counter; duration: Counter };

export type TimedProps<Result> = {
  recorder: UpstreamRecorder;
  target: UpstreamTarget;
  /** The call; its result's `status` (when it has one) decides ok or http_error. */
  run: () => Promise<Result>;
  /** The HTTP status of a result; undefined for a call without one (an SDK write), counted as ok. */
  statusOf?: (result: Result) => number | undefined;
};
