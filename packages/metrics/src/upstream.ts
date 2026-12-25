import type { Metrics } from "./metrics.types.ts";
import type {
  TimedProps,
  UpstreamCall,
  UpstreamCounters,
  UpstreamOutcome,
  UpstreamRecorder,
} from "./upstream.types.ts";

/** `ok` for a 2xx or 3xx status, else `http_error`. */
export function outcomeOfStatus(status: number): UpstreamOutcome {
  return status >= 200 && status < 400 ? "ok" : "http_error";
}

/** `timeout` for an aborted-by-timeout error (also when wrapped as a cause), else `network_error`. */
export function outcomeOfError(error: unknown): UpstreamOutcome {
  for (let current = error, depth = 0; current instanceof Error && depth < 5; depth++) {
    if (current.name === "TimeoutError") {
      return "timeout";
    }
    current = current.cause;
  }
  return "network_error";
}

/** A recorder that counts nothing (no metrics, tests). */
export const silentUpstreamRecorder: UpstreamRecorder = { record: () => undefined };

/** Counts each call into the two counters. */
class CounterRecorder implements UpstreamRecorder {
  private readonly counters: UpstreamCounters;

  constructor(counters: UpstreamCounters) {
    this.counters = counters;
  }

  /** Count finished calls. */
  record(call: UpstreamCall): void {
    const attributes = {
      service: call.service,
      endpoint: call.endpoint,
      outcome: call.outcome,
      status: call.status,
    };
    this.counters.calls.addAmount({ attributes, amount: call.count ?? 1 });
    this.counters.duration.addAmount({ attributes, amount: call.seconds });
  }
}

/**
 * Counters for calls to outside services, labelled by service, endpoint,
 * outcome and status: `upstream_calls_total` and
 * `upstream_duration_seconds_total` in Grafana (their ratio is the average time
 * to an answer). Only fixed names go in the labels; never a URL, an IP or a
 * tool's arguments.
 */
export function createUpstreamRecorder(metrics: Metrics): UpstreamRecorder {
  return new CounterRecorder({
    calls: metrics.counter({
      name: "upstream.calls",
      description: "Calls to outside services, by service, endpoint and result",
    }),
    duration: metrics.counter({
      name: "upstream.duration",
      description: "Seconds spent waiting for outside services' answers, summed",
      unit: "s",
    }),
  });
}

/** Run one call to an outside service and record how it ended and how long it took. */
export async function timed<Result>({
  recorder,
  target,
  run,
  statusOf,
}: TimedProps<Result>): Promise<Result> {
  const started = performance.now();
  try {
    const result = await run();
    const status = statusOf?.(result);
    recorder.record({
      ...target,
      outcome: status === undefined ? "ok" : outcomeOfStatus(status),
      status: status === undefined ? "none" : String(status),
      seconds: (performance.now() - started) / 1000,
    });
    return result;
  } catch (error) {
    recorder.record({
      ...target,
      outcome: outcomeOfError(error),
      status: "none",
      seconds: (performance.now() - started) / 1000,
    });
    throw error;
  }
}
