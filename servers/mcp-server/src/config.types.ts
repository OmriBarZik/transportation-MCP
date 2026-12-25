import type { LogFormat, LogLevel } from "@transit/logger";
import type { GrafanaTarget } from "@transit/metrics";
import type { BackupTarget } from "./sources/platform-store.types.ts";

export type RealtimeProviderName = "auto" | "siri" | "curlbus" | "stride";

/** The server's whole configuration, read once at startup by `readConfig()`. */
export type Config = {
  host: string;
  port: number;
  /** Hostnames `/mcp` answers to (`Host` header, without port); empty allows any. */
  allowedHosts: string[];
  /** `Origin` values allowed on `/mcp`; empty refuses every browser origin. */
  allowedOrigins: string[];
  gtfsUrl: string;
  gtfsMaxAgeHours: number;
  realtimeProvider: RealtimeProviderName;
  motSiriUrl: string;
  motSiriKey?: string;
  /** MOT service-alerts feed URL; alerts are off without it. */
  motAlertsUrl?: string;
  /** Key for the alerts feed (MOT_ALERTS_API_KEY, else the SIRI key). */
  motAlertsKey?: string;
  /** Base URL of the curlbus-relay server (servers/curlbus-relay), without a trailing slash. */
  curlbusRelayUrl: string;
  /** Open Bus Stride base URL, without a trailing slash. */
  strideUrl: string;
  realtimeCacheSeconds: number;
  /** Where the nightly platform backup is uploaded; undefined keeps it on the server only. */
  backupTarget?: BackupTarget;
  /** Where metrics are sent; undefined turns them off. */
  metricsTarget?: GrafanaTarget;
  /** The website's origin, where the view loads its fonts; undefined: the app's own font. */
  siteOrigin?: string;
  logLevel: LogLevel;
  logFormat: LogFormat;
};

export type SiteOriginProps = { siteUrl?: string; mcpUrl?: string };
