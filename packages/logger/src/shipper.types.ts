import type { LogFields, LogLevel, Logger } from "./logger.types.ts";

/**
 * Where logs are sent: a Grafana Cloud stack's OTLP endpoint and its
 * credentials, the same three settings as the metrics (`@transit/metrics`).
 * The token's access policy needs `logs:write` as well as `metrics:write`.
 */
export type LogTarget = { url: string; instanceId: string; token: string };

/** One line, as the logger wrote it. */
export type LogRecord = {
  time: Date;
  level: LogLevel;
  scope: string;
  message: string;
  fields: LogFields;
};

export type CreateLogShipperProps = {
  /** The service's name in compose.yaml; `service_name` in Grafana. */
  service: string;
  version: string;
  /** Without it nothing is kept or sent. */
  target?: LogTarget;
  /**
   * Where the shipper reports its own trouble. Give it a logger without a
   * shipper: a failure to send must not become one more line to send.
   */
  logger?: Logger;
  /** How often lines are sent. Default 10 seconds. */
  intervalMs?: number;
  /** Most lines kept while Grafana can't be reached; the oldest go first. Default 1,000. */
  maxBuffered?: number;
};

export type LogShipper = {
  /** Keep a line to send. Debug lines are never kept. */
  push(record: LogRecord): void;
  /** Send once per interval. Does nothing without a target. */
  start(): void;
  /** Stop, and send what is left (at shutdown). Never throws. */
  stop(): Promise<void>;
};

export type ScrubProps = { value: unknown; depth: number };

export type ScrubFieldsProps = { fields: LogFields; depth?: number };

export type SendLogsProps = { target: LogTarget; timeoutMs: number };

export type OtlpLogsBodyProps = {
  records: LogRecord[];
  service: string;
  version: string;
  instance: string;
};
