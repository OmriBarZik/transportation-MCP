import type {
  LogFields,
  LogFormat,
  LogLevel,
  LogSink,
  Logger,
  CreateLoggerProps,
  FormatLineProps,
  WriteProps,
} from "./logger.types.ts";

export const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];
export const LOG_FORMATS: readonly LogFormat[] = ["json", "pretty"];

const LEVEL_RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** True when a string is one of the log level names. */
export function isLogLevel(value: string): value is LogLevel {
  return Object.hasOwn(LEVEL_RANK, value);
}

/** Make a field value JSON-safe: errors become { name, message, stack }. */
function serializeValue(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
}

/** Serialize every field value. */
function serializeFields(fields: LogFields): LogFields {
  const serialized: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    serialized[key] = serializeValue(value);
  }
  return serialized;
}

/** One line of output in the configured format. */
function formatLine({ format, time, level, scope, message, fields }: FormatLineProps): string {
  if (format === "json") {
    return JSON.stringify({ time: time.toISOString(), level, scope, msg: message, ...fields });
  }
  const extra = Object.keys(fields).length ? ` ${JSON.stringify(fields)}` : "";
  return `${time.toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${message}${extra}`;
}

/**
 * Create a leveled logger that writes through the console
 * (`console.debug` / `info` / `warn` / `error`).
 */
export function createLogger(options: CreateLoggerProps): Logger {
  const level = options.level ?? "info";
  const format = options.format ?? "pretty";
  const sink: LogSink = options.sink ?? console;
  const now = options.now ?? (() => new Date());
  const baseFields = options.fields ?? {};

  const isEnabled = (candidate: LogLevel) => LEVEL_RANK[candidate] >= LEVEL_RANK[level];

  const write = ({ lineLevel, message, fields = {} }: WriteProps) => {
    if (!isEnabled(lineLevel)) {
      return;
    }
    const merged = serializeFields({ ...baseFields, ...fields });
    const time = now();
    const line = formatLine({
      format,
      time,
      level: lineLevel,
      scope: options.scope,
      message,
      fields: merged,
    });
    if (lineLevel !== "debug") {
      options.shipper?.push({
        time,
        level: lineLevel,
        scope: options.scope,
        message,
        fields: merged,
      });
    }
    // Each method is named in full: an indexed call such as sink[lineLevel] hides
    // which console method runs, which stops `bun compile --trim` from trimming.
    if (lineLevel === "debug") {
      sink.debug(line);
    } else if (lineLevel === "info") {
      sink.info(line);
    } else if (lineLevel === "warn") {
      sink.warn(line);
    } else {
      sink.error(line);
    }
  };

  return {
    level,
    scope: options.scope,
    isEnabled,
    debug: (message, fields) => {
      write({ lineLevel: "debug", message, fields });
    },
    info: (message, fields) => {
      write({ lineLevel: "info", message, fields });
    },
    warn: (message, fields) => {
      write({ lineLevel: "warn", message, fields });
    },
    error: (message, fields) => {
      write({ lineLevel: "error", message, fields });
    },
    child: (childScope, fields) =>
      createLogger({
        ...options,
        level,
        format,
        sink,
        now,
        scope: `${options.scope}:${childScope}`,
        fields: { ...baseFields, ...fields },
      }),
  };
}

/** Sink method that discards its input. */
function ignore(): void {}

/** A logger that drops everything (default for library code and tests). */
export function silentLogger(scope = "silent"): Logger {
  return createLogger({
    scope,
    level: "error",
    sink: { debug: ignore, info: ignore, warn: ignore, error: ignore },
  });
}
