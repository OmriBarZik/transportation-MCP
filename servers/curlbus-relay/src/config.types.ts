import type { LogFormat, LogLevel } from "@transit/logger";
import type { GrafanaTarget } from "@transit/metrics";

/** The relay's whole configuration, read once at startup by `readConfig()`. */
export type RelayConfig = {
  host: string;
  port: number;
  /** Base URL of curlbus, without a trailing slash. */
  curlbusUrl: string;
  cacheSeconds: number;
  upstreamTimeoutMs: number;
  /** Where metrics are sent; undefined turns them off. */
  metricsTarget?: GrafanaTarget;
  logLevel: LogLevel;
  logFormat: LogFormat;
};
