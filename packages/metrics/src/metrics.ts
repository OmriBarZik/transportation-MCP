import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { readContainerUsage } from "./container.ts";
import { otlpBody } from "./otlp.ts";
import type {
  AddAmountProps,
  Attributes,
  Counter,
  CounterProps,
  GrafanaTarget,
  Metrics,
  CreateMetricsProps,
  SingleProps,
  SendProps,
  GrafanaTargetProps,
} from "./metrics.types.ts";
import type { MetricSnapshot, Point, Source } from "./otlp.types.ts";

const DEFAULT_INTERVAL_MS = 60_000;
const SEND_TIMEOUT_MS = 10_000;
/** Shorter at shutdown: Docker kills the container 15 s after SIGTERM. */
const FINAL_SEND_TIMEOUT_MS = 3_000;

/** The target when all three settings are present, otherwise undefined (metrics off). */
export function grafanaTarget({
  url,
  instanceId,
  token,
}: GrafanaTargetProps): GrafanaTarget | undefined {
  return url && instanceId && token ? { url, instanceId, token } : undefined;
}

/** A counter's series, keyed by their attributes. */
class CounterSeries implements Counter {
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  private readonly points = new Map<string, Point>();

  constructor(options: CounterProps) {
    this.name = options.name;
    this.description = options.description;
    this.unit = options.unit ?? "";
    for (const attributes of options.series ?? []) {
      this.point(attributes);
    }
  }

  /** Count one. */
  add(attributes: Attributes = {}): void {
    this.point(attributes).value++;
  }

  /** Add an amount; a negative, infinite or NaN one is ignored (a counter never goes down). */
  addAmount({ attributes = {}, amount }: AddAmountProps): void {
    if (Number.isFinite(amount) && amount >= 0) {
      this.point(attributes).value += amount;
    }
  }

  /** The metric as it is now. */
  snapshot(): MetricSnapshot {
    const points = [...this.points.values()].map((point) => ({ ...point }));
    return {
      name: this.name,
      description: this.description,
      unit: this.unit,
      kind: "sum",
      points,
    };
  }

  /** The series with these attributes, created at 0 if new. */
  private point(attributes: Attributes): Point {
    const key = JSON.stringify(
      Object.entries(attributes).toSorted(([left], [right]) => left.localeCompare(right)),
    );
    const existing = this.points.get(key);
    if (existing) {
      return existing;
    }
    const created = { attributes: { ...attributes }, value: 0 };
    this.points.set(key, created);
    return created;
  }
}

/** One value without labels, or nothing when the kernel didn't report it. */
function single({ value, metric }: SingleProps): MetricSnapshot[] {
  return value === undefined ? [] : [{ ...metric, points: [{ attributes: {}, value }] }];
}

/** Sends counters and the container's CPU, memory and traffic to Grafana (see `createMetrics`). */
class GrafanaMetrics implements Metrics {
  private readonly options: CreateMetricsProps;
  private readonly logger: Logger;
  private readonly source: Source;
  private readonly now: () => Date;
  private readonly counters: CounterSeries[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private sending: Promise<void> = Promise.resolve();
  private failing = false;

  constructor(options: CreateMetricsProps) {
    this.options = options;
    this.logger = options.logger ?? silentLogger();
    this.now = options.now ?? (() => new Date());
    this.source = {
      service: options.service,
      version: options.version,
      instance: crypto.randomUUID(),
      startedAt: this.now(),
    };
  }

  /** Create a counter. */
  counter(options: CounterProps): Counter {
    const counter = new CounterSeries(options);
    this.counters.push(counter);
    return counter;
  }

  /** Send now, then once per interval. */
  start(): void {
    const { target, intervalMs = DEFAULT_INTERVAL_MS } = this.options;
    if (!target) {
      this.logger.info("metrics are off: no Grafana target is set");
      return;
    }
    if (this.timer) {
      return;
    }
    const tick = (): void => {
      this.sending = this.send({ target, timeoutMs: SEND_TIMEOUT_MS });
    };
    tick();
    this.timer = setInterval(tick, intervalMs);
  }

  /** Stop the timer, let a send in progress end, and send the final values. */
  async stop(): Promise<void> {
    const { target } = this.options;
    if (!target || !this.timer) {
      return;
    }
    clearInterval(this.timer);
    this.timer = undefined;
    await Promise.race([this.sending, Bun.sleep(FINAL_SEND_TIMEOUT_MS)]);
    await this.send({ target, timeoutMs: FINAL_SEND_TIMEOUT_MS });
  }

  /** Every metric as it is now. */
  private async collect(): Promise<MetricSnapshot[]> {
    const usage = await readContainerUsage(this.options.readFile);
    return [
      ...this.counters.map((counter) => counter.snapshot()),
      // A new value (with a new instance) marks a start: a deploy, a crash
      // Docker restarted, or a server reboot.
      ...single({
        value: Math.floor(this.source.startedAt.getTime() / 1000),
        metric: {
          name: "process.start.time",
          description: "When this server process started, in seconds since the epoch",
          unit: "s",
          kind: "gauge",
        },
      }),
      ...single({
        value: usage.cpuSeconds,
        metric: {
          name: "container.cpu.time",
          description: "CPU time the container has used",
          unit: "s",
          kind: "sum",
        },
      }),
      ...single({
        value: usage.memoryBytes,
        metric: {
          name: "container.memory.usage",
          description: "Memory the container uses, without file cache the kernel can drop",
          unit: "By",
          kind: "gauge",
        },
      }),
      ...single({
        value: usage.memoryLimitBytes,
        metric: {
          name: "container.memory.limit",
          description: "The container's memory limit",
          unit: "By",
          kind: "gauge",
        },
      }),
      {
        name: "container.network.io",
        description: "Bytes the container received and sent",
        unit: "By",
        kind: "sum" as const,
        points: usage.network
          ? [
              { attributes: { direction: "receive" }, value: usage.network.received },
              { attributes: { direction: "transmit" }, value: usage.network.sent },
            ]
          : [],
      },
    ].filter((metric) => metric.points.length > 0);
  }

  /**
   * Send every metric once. Never throws: metrics must not affect the server.
   * Values are totals since the start, so a failed send loses nothing; the
   * next one carries it.
   */
  private async send({ target, timeoutMs }: SendProps): Promise<void> {
    try {
      const metrics = await this.collect();
      if (metrics.length === 0) {
        return;
      }
      const credentials = Buffer.from(`${target.instanceId}:${target.token}`).toString("base64");
      const response = await fetch(`${target.url.replace(/\/$/, "")}/v1/metrics`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${credentials}`,
          "Content-Type": "application/json",
          "Content-Encoding": "gzip",
        },
        // Sent every minute, day and night, and outgoing traffic can cost money: this is 15 times smaller.
        body: Bun.gzipSync(otlpBody({ metrics, source: this.source, now: this.now() })),
        // The credentials go to the configured address and nowhere else.
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const reply = await response.text();
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${reply.slice(0, 200)}`);
      }
      // A 200 can still say that some values were refused.
      if (reply.includes("rejectedDataPoints")) {
        throw new Error(`some values were rejected: ${reply.slice(0, 200)}`);
      }
      this.report(undefined);
    } catch (error) {
      this.report(error instanceof Error ? error.message : String(error));
    }
  }

  /** Log the first failure and the recovery, not every minute in between. */
  private report(error: string | undefined): void {
    if (error !== undefined && !this.failing) {
      this.logger.warn("sending metrics to Grafana failed; still trying", { error });
    } else if (error === undefined && this.failing) {
      this.logger.info("sending metrics to Grafana works again");
    }
    this.failing = error !== undefined;
  }
}

/**
 * Metrics for one server: its own counters, plus the CPU, memory and traffic
 * of the container it runs in, sent straight to Grafana Cloud over OTLP/HTTP.
 *
 *     const metrics = createMetrics({ service: "my-server", version, target, logger });
 *     const jobs = metrics.counter({ name: "jobs", description: "Jobs done" });
 *     metrics.start();
 *     jobs.add();
 *     await metrics.stop(); // on SIGTERM
 */
export function createMetrics(options: CreateMetricsProps): Metrics {
  return new GrafanaMetrics(options);
}
