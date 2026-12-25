import { expect, test } from "bun:test";
import {
  createMetrics,
  createUpstreamRecorder,
  outcomeOfError,
  outcomeOfStatus,
  timed,
} from "../src/index.ts";
import type { UpstreamCall, UpstreamRecorder } from "../src/index.ts";

/** A recorder that keeps what it is given. */
function keeping(calls: UpstreamCall[]): UpstreamRecorder {
  return { record: (call) => calls.push(call) };
}

test("outcomeOfStatus calls 2xx and 3xx ok, the rest http_error", () => {
  expect(outcomeOfStatus(200)).toBe("ok");
  expect(outcomeOfStatus(206)).toBe("ok");
  expect(outcomeOfStatus(304)).toBe("ok");
  expect(outcomeOfStatus(403)).toBe("http_error");
  expect(outcomeOfStatus(503)).toBe("http_error");
});

test("outcomeOfError finds a timeout, also as a wrapped cause", () => {
  const timeout = new DOMException("timed out", "TimeoutError");
  expect(outcomeOfError(timeout)).toBe("timeout");
  expect(outcomeOfError(new Error("Request timed out", { cause: timeout }))).toBe("timeout");
  expect(outcomeOfError(new TypeError("fetch failed"))).toBe("network_error");
  expect(outcomeOfError("not an error")).toBe("network_error");
});

test("timed records the status of an answer and passes the answer on", async () => {
  const calls: UpstreamCall[] = [];
  const result = await timed({
    recorder: keeping(calls),
    target: { service: "stride", endpoint: "/siri_routes/list" },
    run: async () => await Promise.resolve({ status: 429 }),
    statusOf: (answer) => answer.status,
  });
  expect(result).toEqual({ status: 429 });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    service: "stride",
    endpoint: "/siri_routes/list",
    outcome: "http_error",
    status: "429",
  });
  expect(calls[0].seconds).toBeGreaterThanOrEqual(0);
});

test("timed records a failure and throws it on", async () => {
  const calls: UpstreamCall[] = [];
  const failure = new TypeError("fetch failed");
  let thrown: unknown;
  try {
    await timed({
      recorder: keeping(calls),
      target: { service: "mot-gtfs", endpoint: "HEAD feed zip" },
      run: async () => await Promise.reject(failure),
    });
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBe(failure);
  expect(calls[0]).toMatchObject({ outcome: "network_error", status: "none" });
});

test("timed counts a call with no status (an SDK write) as ok", async () => {
  const calls: UpstreamCall[] = [];
  await timed({
    recorder: keeping(calls),
    target: { service: "backup-bucket", endpoint: "PUT object" },
    run: async () => await Promise.resolve(42),
  });
  expect(calls[0]).toMatchObject({ outcome: "ok", status: "none" });
});

test("createUpstreamRecorder makes its two counters on the metrics", () => {
  const made: string[] = [];
  const metrics = createMetrics({ service: "test", version: "0" });
  const counter = metrics.counter.bind(metrics);
  const watching = {
    ...metrics,
    counter: (options: Parameters<typeof counter>[0]) => {
      made.push(`${options.name}|${options.unit ?? ""}`);
      return counter(options);
    },
  };
  const recorder = createUpstreamRecorder(watching);
  recorder.record({
    service: "curlbus",
    endpoint: "/:stop_code",
    outcome: "ok",
    status: "200",
    seconds: 0.2,
  });
  expect(made).toEqual(["upstream.calls|", "upstream.duration|s"]);
});
