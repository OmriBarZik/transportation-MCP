import { grafanaTarget } from "@transit/metrics";
import { type } from "arktype";
import type { WebsiteConfig } from "./config.types.ts";

const port = type("string.integer.parse").to("1 <= number.integer <= 65535");

/**
 * Every environment variable the website reads, with its default, validated by
 * arktype and mapped straight to the typed `WebsiteConfig` the code uses.
 */
const configSchema = type({
  // Drop every variable not declared here.
  "+": "delete",
  HOST: "string = '127.0.0.1'",
  PORT: port.default("3002"),
  // Plain host and path only: it goes into a command people paste into a terminal.
  PUBLIC_MCP_URL:
    "/^https?:\\/\\/[A-Za-z0-9.-]+(:[0-9]+)?(\\/[A-Za-z0-9._~\\/-]*)?$/ = 'http://127.0.0.1:3000/mcp'",
  // The website's own public address, for the sitemap and robots.txt. Default:
  // the origin of PUBLIC_MCP_URL (the two share a hostname).
  "PUBLIC_SITE_URL?": "/^https?:\\/\\/[A-Za-z0-9.-]+(:[0-9]+)?$/",
  // Grafana Cloud, for metrics (@transit/metrics). Off until all three are set.
  "GRAFANA_OTLP_URL?": "string.url",
  "GRAFANA_INSTANCE_ID?": "string",
  "GRAFANA_TOKEN?": "string",
  LOG_LEVEL: "'debug' | 'info' | 'warn' | 'error' = 'info'",
  LOG_FORMAT: "'json' | 'pretty' = 'pretty'",
}).pipe((env): WebsiteConfig => ({
  host: env.HOST,
  port: env.PORT,
  mcpUrl: env.PUBLIC_MCP_URL,
  siteUrl: new URL(env.PUBLIC_SITE_URL ?? env.PUBLIC_MCP_URL).origin,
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
 * The only place in the website that reads `process.env`. Validates every
 * variable and throws one readable error listing all the invalid ones.
 */
export function readConfig(
  source: Record<string, string | undefined> = process.env,
): WebsiteConfig {
  const result = configSchema(withoutEmptyValues(source));
  if (result instanceof type.errors) {
    throw new Error(`Invalid environment variables:\n${result.summary}`);
  }
  return result;
}
