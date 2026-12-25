import { expect, test } from "bun:test";
import { errorMessage } from "../src/errors.ts";
import { Cache, jsonSize } from "../src/util/cache.ts";

/** The value a promise rejects with; fails the test if it resolves. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

test("Cache shares one load between concurrent callers and serves hits", async () => {
  const cache = new Cache<{ value: number }>({ ttlMs: 60_000, max: 10 });
  let loads = 0;
  /** A slow upstream call. */
  const loader = async (): Promise<{ value: number }> => {
    loads++;
    await Bun.sleep(20);
    return { value: loads };
  };
  const [first, second] = await Promise.all([
    cache.get({ key: "stop", loader }),
    cache.get({ key: "stop", loader }),
  ]);
  expect(first).toBe(second);
  expect(await cache.get({ key: "stop", loader })).toBe(first);
  expect(loads).toBe(1);
});

test("Cache entries expire after their lifetime", async () => {
  const cache = new Cache<{ value: number }>({ ttlMs: 30, max: 10 });
  let loads = 0;
  /** Count calls. */
  const loader = async (): Promise<{ value: number }> => await Promise.resolve({ value: ++loads });
  await cache.get({ key: "stop", loader });
  await Bun.sleep(60);
  expect((await cache.get({ key: "stop", loader })).value).toBe(2);
});

test("Cache with a lifetime of 0 does not cache", async () => {
  const cache = new Cache<{ value: number }>({ ttlMs: 0, max: 10 });
  let loads = 0;
  /** Count calls. */
  const loader = async (): Promise<{ value: number }> => await Promise.resolve({ value: ++loads });
  await cache.get({ key: "stop", loader });
  await cache.get({ key: "stop", loader });
  expect(loads).toBe(2);
  expect(cache.size).toBe(0);
});

test("Cache does not keep failed loads", async () => {
  const cache = new Cache<{ value: number }>({ ttlMs: 60_000, max: 10 });
  const error = await rejectionOf(
    cache.get({
      key: "stop",
      loader: async () => await Promise.reject(new Error("upstream down")),
    }),
  );
  expect(errorMessage(error)).toBe("upstream down");
  expect(
    (await cache.get({ key: "stop", loader: async () => await Promise.resolve({ value: 1 }) }))
      .value,
  ).toBe(1);
});

/** Load ten entries of ~31 bytes of JSON each, one after the other. */
async function fillWithTen(cache: Cache<{ text: string }>): Promise<void> {
  for (let index = 0; index < 10; index++) {
    await cache.get({
      key: `key${index}`,
      loader: async () => await Promise.resolve({ text: "x".repeat(20) }),
    });
  }
}

test("Cache stays within its size budget and can be cleared", async () => {
  const cache = new Cache<{ text: string }>({ max: 100, maxSize: 100, sizeOf: jsonSize });
  await fillWithTen(cache);
  // Each entry is ~31 bytes of JSON, so only three fit in 100.
  expect(cache.size).toBe(3);
  cache.clear();
  expect(cache.size).toBe(0);
});
