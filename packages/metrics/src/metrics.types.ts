import type { Logger } from "@transit/logger";
import type { FileReader } from "./container.types.ts";
import type { MetricSnapshot } from "./otlp.types.ts";

/**
 * Labels of one series. Use only values from a small fixed set (a tool name):
 * every distinct combination is a series Grafana stores. Never a user, a stop
 * code or anything else a request brings in.
 */
export type Attributes = Record<string, string>;

/** Where metrics are sent: a Grafana Cloud stack's OTLP endpoint and its credentials. */
export type GrafanaTarget = {
  /** Base URL, e.g. `https://otlp-gateway-prod-eu-west-2.grafana.net/otlp`. */
  url: string;
  /** The stack's OTLP instance id (the user name). */
  instanceId: string;
  /** Access policy token with `metrics:write` only (the password). */
  token: string;
};

export type CreateMetricsProps = {
  /** The service's name in compose.yaml; the `job` label in Grafana. */
  service: string;
  version: string;
  /** Without it nothing is ever sent; counters still work. */
  target?: GrafanaTarget;
  logger?: Logger;
  /** How often metrics are sent. Default one minute. */
  intervalMs?: number;
  /** Reads the cgroup files (tests). */
  readFile?: FileReader;
  now?: () => Date;
};

export type CounterProps = {
  /** Dotted name; `tool.calls` is `tool_calls_total` in Grafana. */
  name: string;
  description: string;
  /**
   * UCUM unit of what is counted, for a counter of amounts: `By` makes
   * `website.sent` `website_sent_bytes_total` in Grafana. Empty (the default) for a plain count.
   */
  unit?: string;
  /**
   * Series that exist from the start at 0. Without them a series first appears
   * at 1, and Grafana's `increase()` misses that first count.
   */
  series?: Attributes[];
};

export type Counter = {
  /** Count one. */
  add(attributes?: Attributes): void;
  /** Add an amount, such as the bytes of a response. Ignores anything but a finite number ≥ 0. */
  addAmount(props: AddAmountProps): void;
};

export type AddAmountProps = { attributes?: Attributes; amount: number };

export type Metrics = {
  /** Create a counter. */
  counter(options: CounterProps): Counter;
  /** Send now, then once per interval. Does nothing without a target. */
  start(): void;
  /** Stop, and send the final values (at shutdown). Never throws. */
  stop(): Promise<void>;
};

export type SingleProps = {
  value: number | undefined;
  metric: Omit<MetricSnapshot, "points">;
};

export type SendProps = { target: GrafanaTarget; timeoutMs: number };

export type GrafanaTargetProps = Partial<GrafanaTarget>;
