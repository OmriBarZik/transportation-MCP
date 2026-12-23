export type CacheOptions<Value> = {
  /** Entry lifetime; omit for entries that live until evicted or cleared, 0 for no caching. */
  ttlMs?: number;
  /** Most entries kept. */
  max: number;
  /** Total size budget, measured by `sizeOf`; both or neither. */
  maxSize?: number;
  sizeOf?: (value: Value) => number;
};

/** What `Cache.get` runs on a miss. */
export type CacheLoader<Value> = () => Promise<Value>;

export type CacheGetOptions<Value> = {
  key: string;
  /** Runs on a miss; its result is cached. */
  loader: CacheLoader<Value>;
};
