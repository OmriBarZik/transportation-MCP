import { silentUpstreamRecorder } from "@transit/metrics";
import type { UpstreamCall, UpstreamRecorder } from "@transit/metrics";
import type { UpstreamTally } from "./upstream.types.ts";

let current: UpstreamRecorder = silentUpstreamRecorder;

/**
 * Where every outside call made through `fetchWithTimeout` is counted. Set once
 * at startup (index.ts), before any call; until then nothing is counted.
 * Module-wide so each client (GTFS, Stride, SIRI…) doesn't need it passed in.
 */
export function useUpstreamRecorder(recorder: UpstreamRecorder): void {
  current = recorder;
}

/** The recorder calls are counted in now. */
export function upstreamRecorder(): UpstreamRecorder {
  return current;
}

/**
 * Collects calls in memory, for code that runs where the metrics aren't (the
 * timetable Worker): its tally is sent back and replayed into the real recorder.
 */
export class TallyRecorder implements UpstreamRecorder {
  private readonly calls = new Map<string, UpstreamCall>();

  /** Add finished calls to the tally. */
  record(call: UpstreamCall): void {
    const key = `${call.service}|${call.endpoint}|${call.outcome}|${call.status}`;
    const existing = this.calls.get(key);
    if (existing) {
      existing.count = (existing.count ?? 1) + (call.count ?? 1);
      existing.seconds += call.seconds;
    } else {
      this.calls.set(key, { ...call, count: call.count ?? 1 });
    }
  }

  /** Everything recorded so far. */
  tally(): UpstreamTally {
    return [...this.calls.values()].map((call) => ({ ...call }));
  }
}

/** True when a value (from a Worker message) is a list of recorded calls. */
export function isUpstreamTally(value: unknown): value is UpstreamTally {
  return (
    Array.isArray(value) &&
    value.every(
      (call: unknown) =>
        typeof call === "object" &&
        call !== null &&
        "service" in call &&
        "endpoint" in call &&
        "outcome" in call &&
        "status" in call &&
        "seconds" in call &&
        typeof call.service === "string" &&
        typeof call.endpoint === "string" &&
        typeof call.status === "string" &&
        typeof call.seconds === "number" &&
        (call.outcome === "ok" ||
          call.outcome === "http_error" ||
          call.outcome === "timeout" ||
          call.outcome === "network_error" ||
          call.outcome === "resting"),
    )
  );
}
