import { type } from "arktype";
import type { SiteConfig } from "./config.types.ts";

const port = type("string.integer.parse").to("1 <= number.integer <= 65535");
/** An http(s) URL, without a trailing slash. */
const httpUrl = type(/^https?:\/\/[^\s"'<>]+$/).pipe((url) => url.replace(/\/+$/, ""));

/**
 * Every environment variable the website reads, with its default, validated by
 * arktype and mapped straight to the typed `SiteConfig` the code uses. The
 * public addresses are settings, not code, so the site's domain can change
 * without a release.
 */
const configSchema = type({
  // Drop every variable not declared here.
  "+": "delete",
  SITE_HOST: "string = '127.0.0.1'",
  SITE_PORT: port.default("3002"),
  "SITE_PUBLIC_URL?": httpUrl,
  "SITE_MCP_URL?": httpUrl,
  "SITE_SOURCE_URL?": httpUrl,
  LOG_LEVEL: "'debug' | 'info' | 'warn' | 'error' = 'info'",
  LOG_FORMAT: "'json' | 'pretty' = 'pretty'",
}).pipe((env): SiteConfig => ({
  host: env.SITE_HOST,
  port: env.SITE_PORT,
  publicUrl: env.SITE_PUBLIC_URL,
  mcpUrl: env.SITE_MCP_URL,
  sourceUrl: env.SITE_SOURCE_URL,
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
export function readConfig(source: Record<string, string | undefined> = process.env): SiteConfig {
  const result = configSchema(withoutEmptyValues(source));
  if (result instanceof type.errors) {
    throw new Error(`Invalid environment variables:\n${result.summary}`);
  }
  return result;
}
