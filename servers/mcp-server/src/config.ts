import { grafanaTarget } from "@transit/metrics";
import { type } from "arktype";
import type { Config, SiteOriginProps } from "./config.types.ts";

const port = type("string.integer.parse").to("1 <= number.integer <= 65535");
const positiveNumber = type("string.numeric.parse").to("number > 0");
const nonNegativeNumber = type("string.numeric.parse").to("number >= 0");
const realtimeProvider = type("string")
  .pipe((value) => value.toLowerCase())
  .to("'auto' | 'siri' | 'curlbus' | 'stride'");

/** Comma-separated list, trimmed and lowercased, empty entries dropped. */
const commaList = type("string").pipe((value) =>
  value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item !== ""),
);

/** Strip one trailing slash so paths can be appended with `${base}/path`. */
function withoutTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/** The website's origin: PUBLIC_SITE_URL, else the origin of PUBLIC_MCP_URL, else none. */
function siteOrigin({ siteUrl, mcpUrl }: SiteOriginProps): string | undefined {
  const url = siteUrl ?? mcpUrl;
  return url === undefined ? undefined : new URL(url).origin;
}

/**
 * Every environment variable the server reads, with its default, validated by
 * arktype and mapped straight to the typed `Config` the code uses.
 */
const configSchema = type({
  // Drop every variable not declared here.
  "+": "delete",
  HOST: "string = '127.0.0.1'",
  PORT: port.default("3000"),
  ALLOWED_HOSTS: commaList.default(""),
  ALLOWED_ORIGINS: commaList.default(""),
  GTFS_URL: "string.url = 'https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip'",
  GTFS_MAX_AGE_HOURS: positiveNumber.default("24"),
  TRANSIT_REALTIME_PROVIDER: realtimeProvider.default("auto"),
  MOT_SIRI_URL: "string.url = 'http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/json'",
  "MOT_SIRI_API_KEY?": "string",
  // MOT service alerts (GTFS-Realtime protobuf). Off until both the URL and a key are set.
  "MOT_ALERTS_URL?": "string.url",
  "MOT_ALERTS_API_KEY?": "string",
  CURLBUS_RELAY_URL: "string.url = 'http://127.0.0.1:3001'",
  STRIDE_URL: "string.url = 'https://open-bus-stride-api.hasadna.org.il'",
  REALTIME_CACHE_SECONDS: nonNegativeNumber.default("20"),
  // Off-server copy of the learned platform database (any S3-compatible bucket, e.g. Cloudflare R2).
  "BACKUP_S3_ENDPOINT?": "string.url",
  "BACKUP_S3_BUCKET?": "string",
  BACKUP_S3_REGION: "string = 'auto'",
  "BACKUP_S3_ACCESS_KEY_ID?": "string",
  "BACKUP_S3_SECRET_ACCESS_KEY?": "string",
  // Grafana Cloud, for metrics (@transit/metrics). Off until all three are set.
  "GRAFANA_OTLP_URL?": "string.url",
  "GRAFANA_INSTANCE_ID?": "string",
  "GRAFANA_TOKEN?": "string",
  // The website's address, where the view loads its fonts from. Default: the origin of
  // PUBLIC_MCP_URL (the two share a hostname). Neither set: the view uses the app's own font.
  "PUBLIC_MCP_URL?": "string.url",
  "PUBLIC_SITE_URL?": "/^https?:\\/\\/[A-Za-z0-9.-]+(:[0-9]+)?$/",
  LOG_LEVEL: "'debug' | 'info' | 'warn' | 'error' = 'info'",
  LOG_FORMAT: "'json' | 'pretty' = 'pretty'",
}).pipe((env): Config => ({
  host: env.HOST,
  port: env.PORT,
  allowedHosts: env.ALLOWED_HOSTS,
  allowedOrigins: env.ALLOWED_ORIGINS,
  gtfsUrl: env.GTFS_URL,
  gtfsMaxAgeHours: env.GTFS_MAX_AGE_HOURS,
  realtimeProvider: env.TRANSIT_REALTIME_PROVIDER,
  motSiriUrl: env.MOT_SIRI_URL,
  motSiriKey: env.MOT_SIRI_API_KEY,
  motAlertsUrl: env.MOT_ALERTS_URL,
  // The MOT developer key usually covers both feeds; a separate one can be set.
  motAlertsKey: env.MOT_ALERTS_API_KEY ?? env.MOT_SIRI_API_KEY,
  curlbusRelayUrl: withoutTrailingSlash(env.CURLBUS_RELAY_URL),
  strideUrl: withoutTrailingSlash(env.STRIDE_URL),
  realtimeCacheSeconds: env.REALTIME_CACHE_SECONDS,
  backupTarget:
    env.BACKUP_S3_ENDPOINT &&
    env.BACKUP_S3_BUCKET &&
    env.BACKUP_S3_ACCESS_KEY_ID &&
    env.BACKUP_S3_SECRET_ACCESS_KEY
      ? {
          endpoint: env.BACKUP_S3_ENDPOINT,
          bucket: env.BACKUP_S3_BUCKET,
          region: env.BACKUP_S3_REGION,
          accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID,
          secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY,
        }
      : undefined,
  metricsTarget: grafanaTarget({
    url: env.GRAFANA_OTLP_URL,
    instanceId: env.GRAFANA_INSTANCE_ID,
    token: env.GRAFANA_TOKEN,
  }),
  siteOrigin: siteOrigin({ siteUrl: env.PUBLIC_SITE_URL, mcpUrl: env.PUBLIC_MCP_URL }),
  logLevel: env.LOG_LEVEL,
  logFormat: env.LOG_FORMAT,
}));

/** Drop unset and empty variables so their defaults apply. */
function withoutEmptyValues(source: Record<string, string | undefined>): Record<string, string> {
  const present: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && value !== "") {
      present[name] = value;
    }
  }
  return present;
}

/**
 * The only place in the code base that reads `process.env`. Validates every
 * variable and throws one readable error listing all the invalid ones, so a
 * misconfiguration fails at startup and not mid-request.
 */
export function readConfig(source: Record<string, string | undefined> = process.env): Config {
  const result = configSchema(withoutEmptyValues(source));
  if (result instanceof type.errors) {
    throw new Error(`Invalid environment variables:\n${result.summary}`);
  }
  return result;
}
