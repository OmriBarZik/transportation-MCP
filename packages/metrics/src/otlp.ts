import type { Attributes } from "./metrics.types.ts";
import type { MetricSnapshot, Point, Source } from "./otlp.types.ts";

/** OTLP's AGGREGATION_TEMPORALITY_CUMULATIVE: values count from the process's start. */
const CUMULATIVE = 2;

/** Nanoseconds since the epoch, as the string OTLP/JSON uses for 64-bit integers. */
function unixNano(time: Date): string {
  return `${BigInt(time.getTime()) * 1_000_000n}`;
}

/** Attributes in OTLP's key/value form. */
function keyValues(attributes: Attributes) {
  return Object.entries(attributes).map(([key, value]) => ({ key, value: { stringValue: value } }));
}

/** One metric in OTLP's form. */
function otlpMetric(metric: MetricSnapshot, source: Source, now: Date) {
  const dataPoints = metric.points.map((point: Point) => ({
    attributes: keyValues(point.attributes),
    startTimeUnixNano: unixNano(source.startedAt),
    timeUnixNano: unixNano(now),
    asDouble: point.value,
  }));
  const { name, description, unit } = metric;
  return metric.kind === "sum"
    ? {
        name,
        description,
        unit,
        sum: { aggregationTemporality: CUMULATIVE, isMonotonic: true, dataPoints },
      }
    : { name, description, unit, gauge: { dataPoints } };
}

/**
 * The body of an OTLP/HTTP metrics request (JSON encoding). Grafana turns the
 * service name into the `job` label and the instance id into `instance`.
 */
export function otlpBody(metrics: MetricSnapshot[], source: Source, now: Date): string {
  return JSON.stringify({
    resourceMetrics: [
      {
        resource: {
          attributes: keyValues({
            "service.name": source.service,
            "service.version": source.version,
            "service.instance.id": source.instance,
          }),
        },
        scopeMetrics: [
          {
            scope: { name: "@transit/metrics" },
            metrics: metrics.map((metric) => otlpMetric(metric, source, now)),
          },
        ],
      },
    ],
  });
}
