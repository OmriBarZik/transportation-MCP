import { LRUCache } from "lru-cache";
import type { CacheGetOptions, CacheLoader, CacheOptions } from "./cache.types.ts";

/**
 * In-memory cache with expiry, a bounded size and de-duplication of
 * concurrent loads (callers asking for the same key share one upstream call).
 * The mechanism is the `lru-cache` package; this only adapts it to
 * "get this key, or load it with this function".
 */
export class Cache<Value extends object> {
  private readonly lru: LRUCache<string, Value, CacheLoader<Value>>;
  private readonly disabled: boolean;

  /** Configure expiry and size bounds. */
  constructor(options: CacheOptions<Value>) {
    // A lifetime of 0 turns caching off (lru-cache itself would read 0 as "never expires").
    this.disabled = options.ttlMs === 0;
    this.lru = new LRUCache<string, Value, CacheLoader<Value>>({
      max: options.max,
      ttl: options.ttlMs || undefined,
      maxSize: options.maxSize,
      sizeCalculation: options.sizeOf
        ? (value: Value): number => Math.max(1, options.sizeOf?.(value) ?? 1)
        : undefined,
      // Failed loads are not cached, and a load is not retried as stale.
      allowStale: false,
      noDeleteOnFetchRejection: false,
      fetchMethod: async (_key, _stale, { context }) => await context(),
    });
  }

  /** The cached value for `key`, or the result of `loader` (then cached). */
  async get({ key, loader }: CacheGetOptions<Value>): Promise<Value> {
    if (this.disabled) {
      return await loader();
    }
    const value = await this.lru.fetch(key, { context: loader });
    // fetchMethod never resolves to undefined, but the type allows it.
    return value ?? (await loader());
  }

  /** Drop every entry (e.g. when the data they came from changed). */
  clear(): void {
    this.lru.clear();
  }

  /** Number of entries (tests, status). */
  get size(): number {
    return this.lru.size;
  }
}

/** Rough size of a JSON-serialisable value in bytes, for size-bounded caches. */
export function jsonSize(value: unknown): number {
  return JSON.stringify(value)?.length ?? 1;
}
