import type { LogFormat, LogLevel } from "@transit/logger";
import type { GrafanaTarget } from "@transit/metrics";

/** The website's whole configuration, read once at startup by `readConfig()`. */
export type WebsiteConfig = {
  host: string;
  port: number;
  /** The MCP server's address, shown on the page for people to copy. */
  mcpUrl: string;
  /** The website's public origin (`https://host`), for the sitemap and robots.txt. */
  siteUrl: string;
  /** Where metrics are sent; undefined turns them off. */
  metricsTarget?: GrafanaTarget;
  logLevel: LogLevel;
  logFormat: LogFormat;
};
