import { grafanaTarget } from "@transit/metrics";
import { type } from "arktype";
import type { HostRedirect, HostRedirectProps, WebsiteConfig } from "./config.types.ts";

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
  // Moving to a new domain (DEPLOY.md): requests whose Host is one of these
  // hostnames get a permanent redirect to the same path at REDIRECT_TO. Off
  // until both are set.
  "REDIRECT_FROM_HOSTS?": "string",
  "REDIRECT_TO?": "/^https:\\/\\/[A-Za-z0-9.-]+$/",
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
  redirect: hostRedirect({ fromHosts: env.REDIRECT_FROM_HOSTS, to: env.REDIRECT_TO }),
  siteUrl: new URL(env.PUBLIC_SITE_URL ?? env.PUBLIC_MCP_URL).origin,
  metricsTarget: grafanaTarget({
    url: env.GRAFANA_OTLP_URL,
    instanceId: env.GRAFANA_INSTANCE_ID,
    token: env.GRAFANA_TOKEN,
  }),
  logLevel: env.LOG_LEVEL,
  logFormat: env.LOG_FORMAT,
}));

/**
 * The old-domain redirect, or undefined (off) unless both settings are set.
 * Throws when the target is itself one of the hosts to redirect (a loop).
 */
function hostRedirect({ fromHosts, to }: HostRedirectProps): HostRedirect | undefined {
  const hosts = (fromHosts ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== "");
  if (hosts.length === 0 || to === undefined) {
    return undefined;
  }
  const target = new URL(to);
  if (hosts.includes(target.hostname)) {
    throw new Error(
      `REDIRECT_TO (${target.hostname}) is one of REDIRECT_FROM_HOSTS: that would loop`,
    );
  }
  return { fromHosts: hosts, to: target.origin };
}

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
