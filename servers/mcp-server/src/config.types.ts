import type { LogFormat, LogLevel } from "@transit/logger";

export type RealtimeProviderName = "auto" | "siri" | "curlbus";

/** The server's whole configuration, read once at startup by `readConfig()`. */
export type Config = {
  host: string;
  port: number;
  gtfsUrl: string;
  gtfsMaxAgeHours: number;
  realtimeProvider: RealtimeProviderName;
  motSiriUrl: string;
  motSiriKey?: string;
  /** Base URL of the curlbus-relay server (servers/curlbus-relay), without a trailing slash. */
  curlbusRelayUrl: string;
  /** Open Bus Stride base URL, without a trailing slash. */
  strideUrl: string;
  realtimeCacheSeconds: number;
  logLevel: LogLevel;
  logFormat: LogFormat;
};
