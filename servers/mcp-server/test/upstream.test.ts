import { afterAll, afterEach, expect, test } from "bun:test";
import { silentUpstreamRecorder } from "@transit/metrics";
import { fetchJson } from "../src/util/http.ts";
import { TallyRecorder, isUpstreamTally, useUpstreamRecorder } from "../src/util/upstream.ts";

const upstream = Bun.serve({
  port: 0,
  routes: {
    "/ok": () => Response.json({ fine: true }),
    "/busy": () => new Response("slow down", { status: 429 }),
  },
});

afterEach(() => {
  useUpstreamRecorder(silentUpstreamRecorder);
});

afterAll(async () => {
  await upstream.stop(true);
});

test("fetchJson counts each call under its service, endpoint and result", async () => {
  const tally = new TallyRecorder();
  useUpstreamRecorder(tally);
  const target = { service: "stride", endpoint: "/siri_routes/list" };
  await fetchJson({ url: new URL("/ok", upstream.url).href, upstream: target });
  await fetchJson({ url: new URL("/ok", upstream.url).href, upstream: target });
  try {
    await fetchJson({ url: new URL("/busy", upstream.url).href, upstream: target });
  } catch {
    // The 429 is thrown as an HttpError; only its count matters here.
  }
  const calls = tally.tally();
  expect(calls.map(({ outcome, status, count }) => ({ outcome, status, count }))).toEqual([
    { outcome: "ok", status: "200", count: 2 },
    { outcome: "http_error", status: "429", count: 1 },
  ]);
  // Only the fixed names: no URL, port or path of the request.
  expect(JSON.stringify(calls)).not.toContain(String(upstream.port));
  expect(isUpstreamTally(calls)).toBe(true);
});

test("fetchJson counts a refused connection as a network error", async () => {
  const tally = new TallyRecorder();
  useUpstreamRecorder(tally);
  try {
    await fetchJson({
      url: "http://127.0.0.1:1/nothing",
      timeoutMs: 2000,
      upstream: { service: "mot-siri", endpoint: "SmQuery" },
    });
  } catch {
    // Expected: nothing listens on port 1.
  }
  expect(tally.tally()[0]).toMatchObject({ outcome: "network_error", status: "none" });
});

test("isUpstreamTally refuses anything but a list of calls", () => {
  expect(isUpstreamTally(undefined)).toBe(false);
  expect(isUpstreamTally([{ service: "x" }])).toBe(false);
  expect(
    isUpstreamTally([{ service: "x", endpoint: "y", outcome: "weird", status: "200", seconds: 1 }]),
  ).toBe(false);
  expect(isUpstreamTally([])).toBe(true);
});
