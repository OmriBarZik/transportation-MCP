import { afterEach, beforeEach, expect, test } from "bun:test";
import { createLogger } from "@transit/logger";
import { createMetrics, grafanaTarget } from "../src/index.ts";
import type { Server } from "bun";
import type { Metrics, CreateMetricsProps } from "../src/index.ts";

type OtlpBody = { resourceMetrics: { scopeMetrics: { metrics: { name: string }[] }[] }[] };

type Received = { path: string; authorization: string | null; body: string };

let grafana: Server<undefined>;
let received: Received[] = [];
let reply: () => Response;
let metrics: Metrics | undefined;
let logged: string[] = [];

beforeEach(() => {
  received = [];
  logged = [];
  reply = () => Response.json({});
  grafana = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      received.push({
        path: new URL(request.url).pathname,
        authorization: request.headers.get("authorization"),
        body: Buffer.from(Bun.gunzipSync(await request.arrayBuffer())).toString(),
      });
      return reply();
    },
  });
});

afterEach(async () => {
  await metrics?.stop();
  metrics = undefined;
  await grafana.stop(true);
});

/** Keep a log line for the test to look at. */
function push(line: string): void {
  logged.push(line);
}

/** Metrics that send to the fake Grafana. */
function make(options: Partial<CreateMetricsProps> = {}): Metrics {
  metrics = createMetrics({
    service: "test-server",
    version: "1.2.3",
    target: { url: `${grafana.url.origin}/otlp/`, instanceId: "42", token: "secret-token" },
    logger: createLogger({
      scope: "test",
      sink: { debug: push, info: push, warn: push, error: push },
    }),
    readFile: async () => await Promise.resolve(undefined),
    ...options,
  });
  return metrics;
}

/** Wait until Grafana has received this many requests. */
async function requests(count: number): Promise<void> {
  const deadline = Date.now() + 2000;
  while (received.length < count) {
    if (Date.now() > deadline) {
      throw new Error(`only ${received.length} of ${count} requests arrived`);
    }
    await Bun.sleep(5);
  }
}

/** True for an OTLP metrics request body (as far as these tests look into it). */
function isOtlpBody(value: unknown): value is OtlpBody {
  return typeof value === "object" && value !== null && "resourceMetrics" in value;
}

/** The metrics in a request, by name. */
function metricsIn(index: number): Record<string, unknown> {
  const body: unknown = JSON.parse(received.at(index)?.body ?? "{}");
  if (!isOtlpBody(body)) {
    throw new Error("not an OTLP metrics request");
  }
  const metricList = body.resourceMetrics[0]?.scopeMetrics[0]?.metrics ?? [];
  return Object.fromEntries(metricList.map((metric) => [metric.name, metric]));
}

test("metrics sends counters from 0 at the start, and the final counts on stop", async () => {
  const counter = make().counter({
    name: "tool.calls",
    description: "Tool calls",
    series: [{ tool: "alpha" }, { tool: "beta" }],
  });
  metrics?.start();
  await requests(1);
  expect(metricsIn(0)["tool.calls"]).toMatchObject({
    sum: {
      aggregationTemporality: 2,
      isMonotonic: true,
      dataPoints: [
        { attributes: [{ key: "tool", value: { stringValue: "alpha" } }], asDouble: 0 },
        { attributes: [{ key: "tool", value: { stringValue: "beta" } }], asDouble: 0 },
      ],
    },
  });

  counter.add({ tool: "beta" });
  counter.add({ tool: "beta" });
  await metrics?.stop();

  expect(received).toHaveLength(2);
  expect(metricsIn(1)["tool.calls"]).toMatchObject({
    sum: { dataPoints: [{ asDouble: 0 }, { asDouble: 2 }] },
  });
});

test("metrics signs in to the OTLP path and names the service", async () => {
  make().counter({ name: "jobs", description: "Jobs", series: [{}] });
  metrics?.start();
  await requests(1);
  expect(received[0]?.path).toBe("/otlp/v1/metrics");
  expect(received[0]?.authorization).toBe(`Basic ${btoa("42:secret-token")}`);
  expect(received[0]?.body).toContain(
    '{"key":"service.name","value":{"stringValue":"test-server"}}',
  );
});

test("metrics includes the container's CPU, memory and traffic for every server", async () => {
  const cgroup: Record<string, string> = {
    "/sys/fs/cgroup/cpu.stat": "usage_usec 1500000\n",
    "/sys/fs/cgroup/memory.current": "2048\n",
    "/sys/fs/cgroup/memory.max": "4096\n",
    "/proc/net/dev": "eth0: 300 1 0 0 0 0 0 0 700 1 0 0 0 0 0 0\n",
  };
  make({ readFile: async (path) => await Promise.resolve(cgroup[path]) }).start();
  await requests(1);
  expect(metricsIn(0)).toMatchObject({
    "container.cpu.time": { unit: "s", sum: { dataPoints: [{ asDouble: 1.5 }] } },
    "container.memory.usage": { unit: "By", gauge: { dataPoints: [{ asDouble: 2048 }] } },
    "container.memory.limit": { unit: "By", gauge: { dataPoints: [{ asDouble: 4096 }] } },
    "container.network.io": {
      unit: "By",
      sum: {
        isMonotonic: true,
        dataPoints: [
          { attributes: [{ key: "direction", value: { stringValue: "receive" } }], asDouble: 300 },
          { attributes: [{ key: "direction", value: { stringValue: "transmit" } }], asDouble: 700 },
        ],
      },
    },
  });
});

test("metrics keeps sending after a failure, logs it once, and never logs the token", async () => {
  reply = () => new Response("nope", { status: 500 });
  make({ intervalMs: 10 }).counter({ name: "jobs", description: "Jobs", series: [{}] });
  metrics?.start();
  await requests(4);
  reply = () => Response.json({});
  await requests(received.length + 2);
  await metrics?.stop();

  expect(logged.filter((line) => line.includes("failed; still trying"))).toHaveLength(1);
  expect(logged.filter((line) => line.includes("works again"))).toHaveLength(1);
  expect(logged.join("\n")).not.toContain("secret-token");
});

test("metrics logs values that Grafana refused in a 200 reply", async () => {
  reply = () => Response.json({ partialSuccess: { rejectedDataPoints: "1", errorMessage: "old" } });
  make().counter({ name: "jobs", description: "Jobs", series: [{}] });
  metrics?.start();
  await metrics?.stop();
  expect(logged.join("\n")).toContain("some values were rejected");
});

test("metrics never sends its credentials on to a redirect", async () => {
  reply = () => Response.redirect(`${grafana.url.origin}/elsewhere`, 307);
  make().counter({ name: "jobs", description: "Jobs", series: [{}] });
  metrics?.start();
  await metrics?.stop();
  expect(received.map((request) => request.path)).not.toContain("/elsewhere");
  expect(logged.join("\n")).toContain("failed; still trying");
});

test("metrics sends nothing without a target, and counting still works", async () => {
  const counter = make({ target: undefined }).counter({ name: "jobs", description: "Jobs" });
  metrics?.start();
  counter.add();
  await metrics?.stop();
  expect(received).toHaveLength(0);
});

test("grafanaTarget needs all three settings", () => {
  expect(grafanaTarget({ url: "https://otlp.example", instanceId: "42", token: "token" })).toEqual({
    url: "https://otlp.example",
    instanceId: "42",
    token: "token",
  });
  expect(grafanaTarget({ url: "https://otlp.example", instanceId: "42" })).toBeUndefined();
  expect(grafanaTarget({})).toBeUndefined();
});

test("metrics adds amounts with their unit, and ignores amounts a counter can't take", async () => {
  const counter = make().counter({
    name: "website.sent",
    description: "Bytes sent",
    unit: "By",
    series: [{ type: "css" }],
  });
  counter.addAmount({ attributes: { type: "css" }, amount: 1500 });
  counter.addAmount({ attributes: { type: "css" }, amount: 500 });
  counter.addAmount({ attributes: { type: "css" }, amount: -10 });
  counter.addAmount({ attributes: { type: "css" }, amount: Number.NaN });
  counter.addAmount({ attributes: { type: "css" }, amount: Number.POSITIVE_INFINITY });
  metrics?.start();
  await requests(1);
  expect(metricsIn(0)["website.sent"]).toMatchObject({
    unit: "By",
    sum: { isMonotonic: true, dataPoints: [{ asDouble: 2000 }] },
  });
});

test("metrics reports when the process started, so a restart shows", async () => {
  make({ now: () => new Date("2026-12-24T10:00:30.900Z") }).start();
  await requests(1);
  expect(metricsIn(0)["process.start.time"]).toMatchObject({
    unit: "s",
    gauge: { dataPoints: [{ asDouble: Date.parse("2026-12-24T10:00:30Z") / 1000 }] },
  });
});
