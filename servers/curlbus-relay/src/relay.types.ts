import type { InternalGuard } from "@transit/internal";
import type { Logger } from "@transit/logger";
import type { UpstreamRecorder } from "@transit/metrics";

/**
 * What the relay sends back for one stop: curlbus's status code and JSON body,
 * unchanged, and its Retry-After when it sent one (so the MCP server rests it as asked).
 */
export type UpstreamReply = { status: number; body: string; retryAfter?: string };

export type CurlbusRelayProps = {
  /** Base URL of curlbus, without a trailing slash. */
  curlbusUrl: string;
  cacheSeconds: number;
  upstreamTimeoutMs: number;
  /** Keeps `/internal/*` from the internet (`@transit/internal`). */
  guard: InternalGuard;
  /** Counts the calls to curlbus (`@transit/metrics`); none by default. */
  upstream?: UpstreamRecorder;
  logger?: Logger;
};

export type CacheEntry = { reply: UpstreamReply; expires: number };

export type JsonResponseProps = { status: number; body: string; retryAfter?: string };
