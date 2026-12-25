import { afterAll, beforeAll, expect, test } from "bun:test";
import { createInternalGuard } from "@transit/internal";
import { silentLogger } from "@transit/logger";
import { createMetrics } from "@transit/metrics";
import { CurlbusRelay, cleanRetryAfter, notFound } from "../src/relay.ts";
import type { UpstreamCall } from "@transit/metrics";
import type { Server } from "bun";

const upstreamCalls: string[] = [];
let upstream: Server<undefined>;
let relayServer: Server<undefined>;
let relayUrl: string;

beforeAll(() => {
  upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      upstreamCalls.push(path);
      if (path === "/429") {
        return new Response(JSON.stringify({ errors: ["slow down"] }), {
          status: 429,
          headers: { "Retry-After": "90" },
        });
      }
      if (path === "/1") {
        return new Response(JSON.stringify({ errors: ["Invalid stop code 1"] }), { status: 400 });
      }
      return new Response(JSON.stringify({ visits: { "21472": [] } }));
    },
  });
  const relay = new CurlbusRelay({
    curlbusUrl: upstream.url.origin,
    cacheSeconds: 60,
    upstreamTimeoutMs: 5000,
    guard: createInternalGuard({
      metrics: createMetrics({ service: "test", version: "0" }),
      logger: silentLogger(),
    }),
  });
  relayServer = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: relay.routes(),
    fetch: notFound,
  });
  relayUrl = relayServer.url.origin;
});

afterAll(async () => {
  await relayServer.stop(true);
  await upstream.stop(true);
});

test("relay forwards curlbus JSON and caches it per stop", async () => {
  const first = await fetch(`${relayUrl}/stops/21472`);
  const second = await fetch(`${relayUrl}/stops/21472`);
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ visits: { "21472": [] } });
  expect(second.status).toBe(200);
  await second.text();
  expect(upstreamCalls).toEqual(["/21472"]);
});

test("relay forwards upstream error status and body", async () => {
  const response = await fetch(`${relayUrl}/stops/1`);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ errors: ["Invalid stop code 1"] });
});

test("relay rejects anything that is not GET /stops/<digits>", async () => {
  const unknown = await fetch(`${relayUrl}/somewhere`);
  expect(unknown.status).toBe(404);
  await unknown.text();
  const badPath = await fetch(`${relayUrl}/stops/abc`);
  expect(badPath.status).toBe(400);
  await badPath.text();
  const traversal = await fetch(`${relayUrl}/stops/..%2F..%2Fetc`);
  expect(traversal.status).toBe(400);
  await traversal.text();
  const post = await fetch(`${relayUrl}/stops/21472`, { method: "POST" });
  expect(post.status).toBe(405);
  await post.text();
  const health = await fetch(`${relayUrl}/internal/health`);
  expect(await health.json()).toEqual({ ok: true });
  const fromInternet = await fetch(`${relayUrl}/internal/health`, { headers: { "cf-ray": "abc" } });
  expect(fromInternet.status).toBe(404);
  await fromInternet.text();
});

test("relay counts the calls that reach curlbus, by result, and not the cached ones", async () => {
  const recorded: UpstreamCall[] = [];
  const counted = new CurlbusRelay({
    curlbusUrl: upstream.url.origin,
    cacheSeconds: 60,
    upstreamTimeoutMs: 5000,
    guard: createInternalGuard({
      metrics: createMetrics({ service: "test", version: "0" }),
      logger: silentLogger(),
    }),
    upstream: { record: (call) => recorded.push(call) },
  });
  await counted.stop("21472");
  await counted.stop("21472");
  await counted.stop("1");
  expect(
    recorded.map(({ service, endpoint, outcome, status }) => ({
      service,
      endpoint,
      outcome,
      status,
    })),
  ).toEqual([
    { service: "curlbus", endpoint: "/:stop_code", outcome: "ok", status: "200" },
    { service: "curlbus", endpoint: "/:stop_code", outcome: "http_error", status: "400" },
  ]);
  expect(recorded.every((call) => call.seconds >= 0)).toBe(true);
});

test("relay passes on curlbus's Retry-After only when it is seconds or an HTTP date", () => {
  expect(cleanRetryAfter("120")).toBe("120");
  expect(cleanRetryAfter("Wed, 21 Oct 2026 07:28:00 GMT")).toBe("Wed, 21 Oct 2026 07:28:00 GMT");
  expect(cleanRetryAfter("soon\r\nX-Evil: 1")).toBeUndefined();
  expect(cleanRetryAfter(null)).toBeUndefined();
});

test("relay forwards curlbus's Retry-After with its refusal", async () => {
  const response = await fetch(`${relayUrl}/stops/429`);
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("90");
  await response.text();
});
