import type { LogFormat, LogLevel } from "@transit/logger";

/** The relay's whole configuration, read once at startup by `readConfig()`. */
export type RelayConfig = {
  host: string;
  port: number;
  /** Base URL of curlbus, without a trailing slash. */
  curlbusUrl: string;
  cacheSeconds: number;
  upstreamTimeoutMs: number;
  logLevel: LogLevel;
  logFormat: LogFormat;
};
