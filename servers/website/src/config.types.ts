import type { LogFormat, LogLevel } from "@transit/logger";

/** The website's whole configuration, read once at startup by `readConfig()`. */
export type SiteConfig = {
  host: string;
  port: number;
  /** The site's own public address (no trailing slash), for links shared on social media; undefined while it has none. */
  publicUrl?: string;
  /** The MCP endpoint people connect their agent to; undefined shows a placeholder. */
  mcpUrl?: string;
  /** Where the source code is published; undefined leaves the link out. */
  sourceUrl?: string;
  logLevel: LogLevel;
  logFormat: LogFormat;
};
