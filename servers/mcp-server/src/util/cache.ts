type CacheEntry<Value> = { value: Value; expires: number };

/**
 * Tiny in-memory TTL cache with in-flight request de-duplication: concurrent
 * callers asking for the same key share one loader call.
 */
export class TtlCache<Value> {
  private readonly store = new Map<string, CacheEntry<Value>>();
  private readonly inflight = new Map<string, Promise<Value>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs: number, maxEntries = 500) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  /** Return the cached value for `key`, or run `loader` once and cache its result. */
  async get(key: string, loader: () => Promise<Value>): Promise<Value> {
    const hit = this.store.get(key);
    if (hit && hit.expires > Date.now()) {
      return hit.value;
    }
    const pending = this.inflight.get(key);
    if (pending) {
      return await pending;
    }
    const loading = this.load(key, loader);
    this.inflight.set(key, loading);
    try {
      return await loading;
    } finally {
      this.inflight.delete(key);
    }
  }

  /** Run the loader and store its result, evicting the oldest entry when full. */
  private async load(key: string, loader: () => Promise<Value>): Promise<Value> {
    const value = await loader();
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expires: Date.now() + this.ttlMs });
    return value;
  }
}
