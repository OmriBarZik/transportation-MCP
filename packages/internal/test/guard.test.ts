import { expect, test } from "bun:test";
import { createLogger } from "@transit/logger";
import { cameThroughCloudflare, createInternalGuard } from "../src/index.ts";
import type { AddAmountProps, CounterProps, Metrics } from "@transit/metrics";
import type { Counted } from "./guard.test.types.ts";

/** Metrics that keep what was counted, and the counter's definition. */
function recordingMetrics() {
  const counted: Counted[] = [];
  const created: CounterProps[] = [];
  const metrics: Metrics = {
    counter: (options: CounterProps) => {
      created.push(options);
      return {
        add: (attributes: Counted = {}) => {
          counted.push(attributes);
        },
        addAmount: (_props: AddAmountProps) => undefined,
      };
    },
    start: () => undefined,
    stop: async () => {
      await Promise.resolve();
    },
  };
  return { metrics, counted, created };
}

/** A request for a path, with these headers. */
function requestFor(headers: Record<string, string> = {}): Request {
  return new Request("http://website:3002/internal/health", { headers });
}

test("cameThroughCloudflare: no Cloudflare header means inside", () => {
  expect(cameThroughCloudflare(requestFor())).toBe(false);
  expect(cameThroughCloudflare(requestFor({ "user-agent": "Docker-Health" }))).toBe(false);
});

test.each(["cf-ray", "CF-Connecting-IP", "cdn-loop", "cf-visitor", "cf-ipcountry"])(
  "cameThroughCloudflare: a %s header means the internet",
  (header) => {
    expect(cameThroughCloudflare(requestFor({ [header]: "x" }))).toBe(true);
  },
);

test("internal guard lets inside requests through without counting or logging", () => {
  const { metrics, counted, created } = recordingMetrics();
  const lines: string[] = [];
  const guard = createInternalGuard({
    metrics,
    logger: createLogger({
      scope: "test",
      sink: {
        debug: () => undefined,
        info: () => undefined,
        warn: (line: string) => lines.push(line),
        error: () => undefined,
      },
    }),
  });
  expect(guard.blocks(requestFor())).toBe(false);
  expect(counted).toEqual([]);
  expect(lines).toEqual([]);
  expect(created[0]).toMatchObject({
    name: "internal.blocked",
    series: [{ reason: "from-internet" }],
  });
});

test("internal guard counts every hit from the internet, but logs at most its limit a minute", () => {
  const { metrics, counted } = recordingMetrics();
  const lines: string[] = [];
  let now = 0;
  const guard = createInternalGuard({
    metrics,
    logsPerMinute: 2,
    now: () => now,
    logger: createLogger({
      scope: "test",
      sink: {
        debug: () => undefined,
        info: () => undefined,
        warn: (line: string) => lines.push(line),
        error: () => undefined,
      },
    }),
  });
  const blocked = Array.from({ length: 5 }, (_entry, index) =>
    guard.blocks(requestFor({ "cf-ray": `ray-${index}`, "cf-connecting-ip": "203.0.113.9" })),
  );
  expect(blocked).toEqual([true, true, true, true, true]);
  expect(counted).toHaveLength(5);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain("/internal/health");
  expect(lines[0]).toContain("ray-0");
  now = 61_000;
  guard.blocks(requestFor({ "cf-ray": "ray-5" }));
  expect(lines).toHaveLength(4);
  expect(lines[2]).toContain('"count":3');
  expect(lines.join("\n")).not.toContain("203.0.113.9");
});
