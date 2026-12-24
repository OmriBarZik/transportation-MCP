import { silentLogger } from "./logger.ts";
import type { LogFields, LogLevel, Logger } from "./logger.types.ts";
import type {
  CreateLogShipperProps,
  LogRecord,
  LogShipper,
  OtlpLogsBodyProps,
  ScrubFieldsProps,
  ScrubProps,
  SendLogsProps,
} from "./shipper.types.ts";

const DEFAULT_INTERVAL_MS = 10_000;
const DEFAULT_MAX_BUFFERED = 1_000;
/**
 * Most characters of fields one line keeps; a line with more keeps only its
 * message. With the buffer's limit, an outage holds at most about 10 MB.
 */
const MAX_FIELDS_TEXT = 8_000;
/** Most lines in one request. */
const MAX_BATCH = 500;
const SEND_TIMEOUT_MS = 10_000;
/** Shorter at shutdown: Docker kills the container 15 s after SIGTERM. */
const FINAL_SEND_TIMEOUT_MS = 3_000;
/** After a failure, wait this long, doubling up to the most, before trying again. */
const FIRST_BACKOFF_MS = 10_000;
const MAX_BACKOFF_MS = 5 * 60_000;
/** Longest text kept in a message or field; a stack trace is still readable at this size. */
const MAX_TEXT = 2_000;
const MAX_DEPTH = 4;
const MAX_ITEMS = 20;

/**
 * Field names that can hold a visitor's details or a secret. A field with one
 * of these names is never sent, at any depth, whatever a log line puts in it.
 * The line still goes to the container's own output as it was.
 */
const DROPPED_FIELD =
  /^(ip|ips|client_?ip|remote_?(addr|address|ip)|x[-_]?forwarded[-_]?for|forwarded|x[-_]?real[-_]?ip|cf[-_]?connecting[-_]?ip|query|search|q|args|arguments|params|input|headers|authorization|auth|cookie|cookies|set[-_]?cookie|token|access[-_]?token|refresh[-_]?token|password|passwd|secret|api[-_]?key|apikey|key)$/i;

/** A URL's query string, which can carry an API key (MoT's `?Key=`). */
const URL_QUERY = /(\bhttps?:\/\/[^\s?#"'<>]+)\?[^\s#"'<>]*/gi;
/** An IPv4 address. */
const IPV4 = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;

/** OTLP severity numbers. */
const SEVERITY: Record<LogLevel, number> = { debug: 5, info: 9, warn: 13, error: 17 };

/** Text safe to send: no URL query strings, no IPv4 addresses, and not too long. */
export function scrubText(text: string): string {
  const clean = text.replace(URL_QUERY, "$1?[removed]").replace(IPV4, "[ip]");
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT)}…` : clean;
}

/** A field value safe to send: dropped names removed, text scrubbed, size bounded. */
function scrubValue({ value, depth }: ScrubProps): unknown {
  if (typeof value === "string") {
    return scrubText(value);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return "[too deep]";
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ITEMS).map((item) => scrubValue({ value: item, depth: depth + 1 }));
  }
  return scrubFields({ fields: Object.fromEntries(Object.entries(value)), depth: depth + 1 });
}

/** Fields safe to send (see `DROPPED_FIELD`). */
export function scrubFields({ fields, depth = 0 }: ScrubFieldsProps): LogFields {
  const kept: LogFields = {};
  for (const [name, value] of Object.entries(fields).slice(0, MAX_ITEMS)) {
    if (!DROPPED_FIELD.test(name)) {
      kept[name] = scrubValue({ value, depth });
    }
  }
  return kept;
}

/** Nanoseconds since the epoch, as the string OTLP/JSON uses for 64-bit integers. */
function unixNano(time: Date): string {
  return `${BigInt(time.getTime()) * 1_000_000n}`;
}

/** A field value in OTLP's form: numbers and booleans as they are, anything else as text. */
function anyValue(value: unknown) {
  if (typeof value === "boolean") {
    return { boolValue: value };
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? { intValue: `${value}` } : { doubleValue: value };
  }
  return { stringValue: typeof value === "string" ? value : (JSON.stringify(value) ?? "") };
}

/**
 * The body of an OTLP/HTTP logs request (JSON encoding). Grafana Cloud stores
 * it in Loki: `service.name` becomes the `service_name` label, and the scope
 * and the fields become structured metadata.
 */
export function otlpLogsBody({ records, service, version, instance }: OtlpLogsBodyProps): string {
  const resource = {
    "service.name": service,
    "service.version": version,
    "service.instance.id": instance,
  };
  return JSON.stringify({
    resourceLogs: [
      {
        resource: {
          attributes: Object.entries(resource).map(([key, value]) => ({
            key,
            value: { stringValue: value },
          })),
        },
        scopeLogs: [
          {
            scope: { name: "@transit/logger" },
            logRecords: records.map((record) => ({
              timeUnixNano: unixNano(record.time),
              severityNumber: SEVERITY[record.level],
              severityText: record.level.toUpperCase(),
              body: { stringValue: record.message },
              attributes: Object.entries({ scope: record.scope, ...record.fields }).map(
                ([key, value]) => ({ key, value: anyValue(value) }),
              ),
            })),
          },
        ],
      },
    ],
  });
}

/** Keeps lines in a bounded buffer and sends them to Grafana in batches (see `createLogShipper`). */
class GrafanaLogShipper implements LogShipper {
  private readonly options: CreateLogShipperProps;
  private readonly logger: Logger;
  private readonly instance = crypto.randomUUID();
  private buffer: LogRecord[] = [];
  private dropped = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private sending: Promise<void> | undefined;
  private failing = false;
  private backoffMs = 0;
  private nextAttempt = 0;

  constructor(options: CreateLogShipperProps) {
    this.options = options;
    this.logger = options.logger ?? silentLogger();
  }

  /** Keep a line, scrubbed now so nothing unsafe sits in memory either. */
  push(record: LogRecord): void {
    if (!this.options.target || record.level === "debug") {
      return;
    }
    const fields = scrubFields({ fields: record.fields });
    this.buffer.push({
      ...record,
      message: scrubText(record.message),
      fields:
        JSON.stringify(fields).length > MAX_FIELDS_TEXT
          ? { fields: "[too long, left out]" }
          : fields,
    });
    this.trim();
    if (this.buffer.length >= MAX_BATCH && this.timer) {
      void this.flush(SEND_TIMEOUT_MS);
    }
  }

  /** Send once per interval. */
  start(): void {
    const { target, intervalMs = DEFAULT_INTERVAL_MS } = this.options;
    if (!target) {
      this.logger.info("logs stay local: no Grafana target is set");
      return;
    }
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => void this.flush(SEND_TIMEOUT_MS), intervalMs);
  }

  /** Stop the timer, let a send in progress end, and send what is left. */
  async stop(): Promise<void> {
    if (!this.options.target || !this.timer) {
      return;
    }
    clearInterval(this.timer);
    this.timer = undefined;
    await Promise.race([this.sending, Bun.sleep(FINAL_SEND_TIMEOUT_MS)]);
    this.nextAttempt = 0;
    await this.flush(FINAL_SEND_TIMEOUT_MS);
  }

  /** Drop the oldest lines past the limit, and count them. */
  private trim(): void {
    const { maxBuffered = DEFAULT_MAX_BUFFERED } = this.options;
    const excess = this.buffer.length - maxBuffered;
    if (excess > 0) {
      this.buffer.splice(0, excess);
      this.dropped += excess;
    }
  }

  /** Send one batch, unless a send is in progress or a failure asked to wait. */
  private async flush(timeoutMs: number): Promise<void> {
    const { target } = this.options;
    if (!target || this.sending || this.buffer.length === 0 || Date.now() < this.nextAttempt) {
      return;
    }
    this.sending = this.send({ target, timeoutMs });
    try {
      await this.sending;
    } finally {
      this.sending = undefined;
    }
  }

  /**
   * Send the oldest lines. Never throws: logs must not affect the server. On
   * failure the lines go back to the front of the buffer, and the next try
   * waits longer each time, so an outage costs little traffic and bounded memory.
   */
  private async send({ target, timeoutMs }: SendLogsProps): Promise<void> {
    const batch = this.buffer.splice(0, MAX_BATCH);
    const dropped = this.dropped;
    const records =
      dropped > 0
        ? [
            ...batch,
            {
              time: new Date(),
              level: "warn" as const,
              scope: "logs",
              message: "log lines dropped while Grafana could not be reached",
              fields: { dropped },
            },
          ]
        : batch;
    try {
      const credentials = Buffer.from(`${target.instanceId}:${target.token}`).toString("base64");
      const response = await fetch(`${target.url.replace(/\/$/, "")}/v1/logs`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${credentials}`,
          "Content-Type": "application/json",
          "Content-Encoding": "gzip",
        },
        body: Bun.gzipSync(
          otlpLogsBody({
            records,
            service: this.options.service,
            version: this.options.version,
            instance: this.instance,
          }),
        ),
        // The credentials go to the configured address and nowhere else.
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const reply = await response.text();
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${reply.slice(0, 200)}`);
      }
      // A 200 can still say that some lines were refused; they are not sent again.
      if (reply.includes("rejectedLogRecords")) {
        this.logger.warn("Grafana refused some log lines", { reply: reply.slice(0, 200) });
      }
      this.dropped -= dropped;
      this.backoffMs = 0;
      this.nextAttempt = 0;
      this.report(undefined);
    } catch (error) {
      this.buffer.unshift(...batch);
      this.trim();
      this.backoffMs = Math.min(MAX_BACKOFF_MS, this.backoffMs * 2 || FIRST_BACKOFF_MS);
      this.nextAttempt = Date.now() + this.backoffMs;
      this.report(error instanceof Error ? error.message : String(error));
    }
  }

  /** Log the first failure and the recovery, not every try in between. */
  private report(error: string | undefined): void {
    if (error !== undefined && !this.failing) {
      this.logger.warn("sending logs to Grafana failed; still trying", { error });
    } else if (error === undefined && this.failing) {
      this.logger.info("sending logs to Grafana works again");
    }
    this.failing = error !== undefined;
  }
}

/**
 * Sends a server's info, warning and error lines to Grafana Cloud's OTLP logs
 * endpoint (Loki), in gzipped batches every 10 seconds. Debug lines never
 * leave the server. Before anything is kept, fields that can hold a visitor's
 * details or a secret are dropped, URL query strings and IPv4 addresses are
 * removed from text, and long text is cut. The buffer is bounded, so an outage
 * can't grow memory. Pass it to `createLogger({ shipper })`.
 *
 *     const logs = createLogShipper({ service: "my-server", version, target, logger: local });
 *     const logger = createLogger({ scope: "my-server", shipper: logs });
 *     logs.start();
 *     await logs.stop(); // on SIGTERM
 */
export function createLogShipper(options: CreateLogShipperProps): LogShipper {
  return new GrafanaLogShipper(options);
}
