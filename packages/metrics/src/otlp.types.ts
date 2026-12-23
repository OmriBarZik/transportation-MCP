import type { Attributes } from "./metrics.types.ts";

export type Point = { attributes: Attributes; value: number };

/** One metric to send: `sum` only ever goes up (a counter), `gauge` goes up and down. */
export type MetricSnapshot = {
  name: string;
  description: string;
  /** UCUM unit (`s`, `By`); it becomes part of the name in Grafana. Empty for a plain count. */
  unit: string;
  kind: "sum" | "gauge";
  points: Point[];
};

/** Which process the metrics are from. */
export type Source = {
  service: string;
  version: string;
  /** Random per process, so an old and a new container never share a series. */
  instance: string;
  startedAt: Date;
};

export type OtlpMetricOptions = { metric: MetricSnapshot; source: Source; now: Date };

export type OtlpBodyOptions = { metrics: MetricSnapshot[]; source: Source; now: Date };
