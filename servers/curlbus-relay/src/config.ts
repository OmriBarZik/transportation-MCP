import { grafanaTarget } from "@transit/metrics";
import { type } from "arktype";
import type { RelayConfig } from "./config.types.ts";

const port = type("string.integer.parse").to("1 <= number.integer <= 65535");
const positiveInteger = type("string.integer.parse").to("number.integer > 0");
const nonNegativeNumber = type("string.numeric.parse").to("number >= 0");

/**
 * Every environment variable the relay reads, with its default, validated by
 * arktype and mapped straight to the typed `RelayConfig` the code uses.
 */
const configSchema = type({
  // Drop every variable not declared here.
  "+": "delete",
  RELAY_HOST: "string = '127.0.0.1'",
  RELAY_PORT: port.default("3001"),
  CURLBUS_URL: "string.url = 'https://curlbus.app'",
  RELAY_CACHE_SECONDS: nonNegativeNumber.default("20"),
  RELAY_UPSTREAM_TIMEOUT_MS: positiveInteger.default("20000"),
  // Grafana Cloud, for metrics (@transit/metrics). Off until all three are set.
  "GRAFANA_OTLP_URL?": "string.url",
  "GRAFANA_INSTANCE_ID?": "string",
  "GRAFANA_TOKEN?": "string",
  LOG_LEVEL: "'debug' | 'info' | 'warn' | 'error' = 'info'",
  LOG_FORMAT: "'json' | 'pretty' = 'pretty'",
}).pipe((env): RelayConfig => ({
  host: env.RELAY_HOST,
  port: env.RELAY_PORT,
  curlbusUrl: env.CURLBUS_URL.replace(/\/$/, ""),
  cacheSeconds: env.RELAY_CACHE_SECONDS,
  upstreamTimeoutMs: env.RELAY_UPSTREAM_TIMEOUT_MS,
  metricsTarget: grafanaTarget({
    url: env.GRAFANA_OTLP_URL,
    instanceId: env.GRAFANA_INSTANCE_ID,
    token: env.GRAFANA_TOKEN,
  }),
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
 * The only place in the relay that reads `process.env`. Validates every
 * variable and throws one readable error listing all the invalid ones.
 */
export function readConfig(source: Record<string, string | undefined> = process.env): RelayConfig {
  const result = configSchema(withoutEmptyValues(source));
  if (result instanceof type.errors) {
    throw new Error(`Invalid environment variables:\n${result.summary}`);
  }
  return result;
}
