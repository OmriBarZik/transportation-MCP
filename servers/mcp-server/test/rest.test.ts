import { expect, test } from "bun:test";
import {
  FAILING_REST_MS,
  MAX_REST_MS,
  ProviderRestingError,
  ProviderRests,
  REFUSED_REST_MS,
  retryAfterMs,
} from "../src/util/rest.ts";
import type { Clock, FailTogetherProps, RestingProps } from "./rest.test.types.ts";

/** Rests on a clock the test moves. */
function makeRests(): { rests: ProviderRests; clock: Clock } {
  const clock: Clock = { now: 1_000_000 };
  return { rests: new ProviderRests({ now: () => clock.now }), clock };
}

/** True when the service is resting now. */
function resting({ rests, service }: RestingProps): boolean {
  try {
    rests.check(service);
    return false;
  } catch (error) {
    return error instanceof ProviderRestingError;
  }
}

/** Calls sent at the same time that all get no answer. */
function failTogether({ rests, service, calls }: FailTogetherProps): void {
  for (let call = 0; call < calls; call++) {
    rests.observe({ service });
  }
}

test("ProviderRests rests a service that refuses us, twice as long each time in a row", () => {
  const { rests, clock } = makeRests();
  rests.observe({ service: "curlbus", status: 403 });
  expect(resting({ rests, service: "curlbus" })).toBe(true);
  // Other services are not affected.
  expect(resting({ rests, service: "stride" })).toBe(false);
  clock.now += REFUSED_REST_MS + 1;
  expect(resting({ rests, service: "curlbus" })).toBe(false);
  // The probe is refused again: ten minutes this time.
  rests.observe({ service: "curlbus", status: 429 });
  clock.now += REFUSED_REST_MS + 1;
  expect(resting({ rests, service: "curlbus" })).toBe(true);
  clock.now += REFUSED_REST_MS;
  expect(resting({ rests, service: "curlbus" })).toBe(false);
});

test("ProviderRests ends the streak on any answer that isn't a refusal or a failure", () => {
  const { rests, clock } = makeRests();
  rests.observe({ service: "curlbus", status: 403 });
  clock.now += REFUSED_REST_MS + 1;
  rests.observe({ service: "curlbus", status: 404 });
  rests.observe({ service: "curlbus", status: 403 });
  // Back to the first, five-minute rest.
  clock.now += REFUSED_REST_MS + 1;
  expect(resting({ rests, service: "curlbus" })).toBe(false);
});

test("ProviderRests rests a service after three failures in a row, not before", () => {
  const { rests, clock } = makeRests();
  rests.observe({ service: "stride", status: 502 });
  rests.observe({ service: "stride" });
  expect(resting({ rests, service: "stride" })).toBe(false);
  rests.observe({ service: "stride", status: 504 });
  expect(resting({ rests, service: "stride" })).toBe(true);
  clock.now += FAILING_REST_MS + 1;
  expect(resting({ rests, service: "stride" })).toBe(false);
  // A success in between starts the count again.
  rests.observe({ service: "stride", status: 500 });
  rests.observe({ service: "stride", status: 200 });
  rests.observe({ service: "stride", status: 500 });
  rests.observe({ service: "stride", status: 500 });
  expect(resting({ rests, service: "stride" })).toBe(false);
});

test("ProviderRests rests as long as Retry-After asks, up to an hour", () => {
  const { rests, clock } = makeRests();
  rests.observe({ service: "mot-gtfs", status: 503, retryAfter: "120" });
  clock.now += 119_000;
  expect(resting({ rests, service: "mot-gtfs" })).toBe(true);
  clock.now += 2000;
  expect(resting({ rests, service: "mot-gtfs" })).toBe(false);
  rests.observe({ service: "mot-gtfs", status: 429, retryAfter: "86400" });
  clock.now += MAX_REST_MS + 1;
  expect(resting({ rests, service: "mot-gtfs" })).toBe(false);
});

test("ProviderRests says when a resting service will be asked again", () => {
  const { rests } = makeRests();
  rests.observe({ service: "curlbus-relay", status: 403 });
  let message = "";
  try {
    rests.check("curlbus-relay");
  } catch (error) {
    message = error instanceof Error ? error.message : "";
  }
  expect(message).toMatch(
    /^curlbus-relay is resting after it refused our requests; asking it again after \d{2}:\d{2}$/,
  );
});

test("retryAfterMs reads seconds and HTTP dates, and nothing else", () => {
  const now = Date.parse("2026-12-25T10:00:00Z");
  expect(retryAfterMs({ value: "30", now })).toBe(30_000);
  expect(retryAfterMs({ value: "Fri, 25 Dec 2026 10:02:00 GMT", now })).toBe(120_000);
  expect(retryAfterMs({ value: "later", now })).toBeUndefined();
  expect(retryAfterMs({ value: null, now })).toBeUndefined();
});

test("ProviderRests counts calls that fail together as one trouble, not a longer rest for each", () => {
  const { rests, clock } = makeRests();
  // Seven calls sent at once all time out: the third starts the rest, the others were already out.
  failTogether({ rests, service: "stride", calls: 7 });
  clock.now += FAILING_REST_MS + 1;
  expect(resting({ rests, service: "stride" })).toBe(false);
});

test("ProviderRests rests again, twice as long, when the first call after a rest fails", () => {
  const { rests, clock } = makeRests();
  rests.observe({ service: "stride" });
  rests.observe({ service: "stride" });
  rests.observe({ service: "stride" });
  clock.now += FAILING_REST_MS + 1;
  rests.observe({ service: "stride", status: 500 });
  clock.now += FAILING_REST_MS + 1;
  expect(resting({ rests, service: "stride" })).toBe(true);
  clock.now += FAILING_REST_MS;
  expect(resting({ rests, service: "stride" })).toBe(false);
});

test("ProviderRests is not cut short by a call that was already out when the rest began", () => {
  const { rests, clock } = makeRests();
  rests.observe({ service: "curlbus-relay", status: 403 });
  rests.observe({ service: "curlbus-relay", status: 429, retryAfter: "10" });
  clock.now += 11_000;
  expect(resting({ rests, service: "curlbus-relay" })).toBe(true);
  clock.now += REFUSED_REST_MS;
  expect(resting({ rests, service: "curlbus-relay" })).toBe(false);
});
