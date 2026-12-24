import type { LogFormat, LogLevel } from "@transit/logger";
import type { GrafanaTarget } from "@transit/metrics";

/** The website's whole configuration, read once at startup by `readConfig()`. */
export type WebsiteConfig = {
  host: string;
  port: number;
  /** The MCP server's address, shown on the page for people to copy. */
  mcpUrl: string;
  /** Old hostnames that redirect to the new domain; undefined: no redirect. */
  redirect?: HostRedirect;
  /** The website's public origin (`https://host`), for the sitemap and robots.txt. */
  siteUrl: string;
  /** Where metrics are sent; undefined turns them off. */
  metricsTarget?: GrafanaTarget;
  logLevel: LogLevel;
  logFormat: LogFormat;
};

/** A permanent redirect from old hostnames to the same path on a new origin. */
export type HostRedirect = {
  /** Lowercased hostnames, without port. */
  fromHosts: string[];
  /** `https://<host>`, without a trailing slash. */
  to: string;
};

export type HostRedirectProps = { fromHosts: string | undefined; to: string | undefined };
