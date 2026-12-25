import { afterAll, expect, test } from "bun:test";
import { readConfig } from "../src/config.ts";
import { RealtimeService } from "../src/realtime.ts";
import { ProviderRests, REFUSED_REST_MS, useProviderRests } from "../src/util/rest.ts";
import type { RealtimeProvider } from "../src/sources/realtime.types.ts";
import type { FakeFallback } from "./realtime.test.types.ts";

let relayCalls = 0;
// A relay that passes on curlbus.app's refusal: a 403 HTML page, as production gets it.
const relay = Bun.serve({
  port: 0,
  fetch: () => {
    relayCalls++;
    return new Response("<html><center>nginx</center></html>", {
      status: 403,
      headers: { "Content-Type": "text/html" },
    });
  },
});

afterAll(async () => {
  useProviderRests(new ProviderRests());
  await relay.stop(true);
});

/** A fallback provider that answers every stop with no visits, counting its calls. */
function fakeFallback(counter: FakeFallback): RealtimeProvider {
  return {
    name: "stride",
    getStopVisits: async ({ stopCode }) => {
      counter.calls++;
      return await Promise.resolve({
        stopCode,
        visits: [],
        responseTime: new Date(0),
        provider: "fake stride",
        note: "estimated",
      });
    },
  };
}

test("RealtimeService answers from the fallback when curlbus refuses, and rests curlbus", async () => {
  relayCalls = 0;
  const counter: FakeFallback = { calls: 0 };
  let now = 1_000_000;
  useProviderRests(new ProviderRests({ now: () => now }));
  const realtime = new RealtimeService({
    config: readConfig({ CURLBUS_RELAY_URL: relay.url.href, REALTIME_CACHE_SECONDS: "0" }),
    fallback: fakeFallback(counter),
  });
  expect(realtime.providerNames).toEqual(["curlbus", "stride"]);
  const first = await realtime.getStopVisits({ stopCode: "21472", previewMinutes: 60 });
  expect(first.provider).toBe("fake stride");
  expect(relayCalls).toBe(1);
  // Within the rest: straight to the fallback, curlbus is not asked.
  await realtime.getStopVisits({ stopCode: "21472", previewMinutes: 60 });
  expect(relayCalls).toBe(1);
  expect(counter.calls).toBe(2);
  // After it: curlbus is asked again.
  now += REFUSED_REST_MS + 1;
  await realtime.getStopVisits({ stopCode: "21472", previewMinutes: 60 });
  expect(relayCalls).toBe(2);
});

test("RealtimeService says when a refused provider is asked again if nothing else can answer", async () => {
  useProviderRests(new ProviderRests());
  const realtime = new RealtimeService({
    config: readConfig({
      CURLBUS_RELAY_URL: relay.url.href,
      REALTIME_CACHE_SECONDS: "0",
      TRANSIT_REALTIME_PROVIDER: "curlbus",
    }),
  });
  let first: unknown;
  try {
    await realtime.getStopVisits({ stopCode: "21472", previewMinutes: 60 });
  } catch (error) {
    first = error;
  }
  expect(first instanceof Error ? first.message : "").toContain("HTTP 403");
  let second: unknown;
  try {
    await realtime.getStopVisits({ stopCode: "21472", previewMinutes: 60 });
  } catch (error) {
    second = error;
  }
  expect(second instanceof Error ? second.message : "").toContain(
    "curlbus-relay is resting after it refused our requests",
  );
});

test("RealtimeService uses only Stride in stride mode", () => {
  const realtime = new RealtimeService({
    config: readConfig({ TRANSIT_REALTIME_PROVIDER: "stride" }),
    fallback: fakeFallback({ calls: 0 }),
  });
  expect(realtime.providerNames).toEqual(["stride"]);
});
