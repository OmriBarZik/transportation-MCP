import type { LogShipper } from "./shipper.types.ts";

export type LogLevel = "debug" | "info" | "warn" | "error";

/** `json`: one JSON object per line (for log collectors). `pretty`: human-readable. */
export type LogFormat = "json" | "pretty";

export type LogFields = Record<string, unknown>;

/** The console methods the logger writes through (injectable for tests). */
export type LogSink = Pick<Console, "debug" | "info" | "warn" | "error">;

export type CreateLoggerProps = {
  /** Component name shown on every line, e.g. "mcp-server" or "mcp-server:gtfs". */
  scope: string;
  /** Lowest level that is written. Default "info". */
  level?: LogLevel;
  format?: LogFormat;
  /** Fields added to every line of this logger and its children. */
  fields?: LogFields;
  sink?: LogSink;
  now?: () => Date;
  /**
   * Also sends the info, warning and error lines this logger writes to Grafana
   * (`createLogShipper`). The container's output keeps every line as it is.
   */
  shipper?: LogShipper;
};

export type Logger = {
  readonly level: LogLevel;
  readonly scope: string;
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  /** True when `level` would be written (to skip building expensive fields). */
  isEnabled(level: LogLevel): boolean;
  /** A logger whose scope is `<scope>:<childScope>`, sharing level, format and sink. */
  child(childScope: string, fields?: LogFields): Logger;
};

export type FormatLineProps = {
  format: LogFormat;
  time: Date;
  level: LogLevel;
  scope: string;
  message: string;
  fields: LogFields;
};

export type WriteProps = { lineLevel: LogLevel; message: string; fields?: LogFields };
