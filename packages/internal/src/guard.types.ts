import type { Logger } from "@transit/logger";
import type { Metrics } from "@transit/metrics";

export type CreateInternalGuardProps = {
  /** Where the `internal.blocked` counter is created. */
  metrics: Metrics;
  logger: Logger;
  /** Most warning lines per minute; past it, hits are only counted. Default 20. */
  logsPerMinute?: number;
  now?: () => number;
};

export type InternalGuard = {
  /**
   * True when the request came from outside, through Cloudflare: then it has
   * been counted and logged, and the caller answers a plain 404, as for an
   * address that doesn't exist.
   */
  blocks(request: Request): boolean;
};
