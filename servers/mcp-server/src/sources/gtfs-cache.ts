import { isAbsolute, join, relative } from "node:path";
import type { CacheFilePathProps } from "./gtfs-cache.types.ts";

/** Small GTFS tables kept as CSV text (gtfs-static.ts). */
export const GTFS_FILES = ["agency.txt", "routes.txt", "stops.txt", "translations.txt"] as const;

/** Stop-call shards of the timetable index: a stop's calls are all in shard `stopIndex % count`. */
export const TIMETABLE_SHARD_COUNT = 256;

/** Name of timetable shard `index` ("timetable-shard-007.bin"). */
export function timetableShardName(index: number): string {
  return `timetable-shard-${String(index).padStart(3, "0")}.bin`;
}

/** Every file of the timetable index (gtfs-timetable.ts), meta first. */
export const TIMETABLE_FILES: readonly string[] = [
  "timetable-meta.json",
  "timetable-keys.json",
  "timetable-trips.bin",
  "timetable-patterns.json",
  "timetable-other-stops.json",
  ...Array.from({ length: TIMETABLE_SHARD_COUNT }, (_unused, index) => timetableShardName(index)),
];

/** Every file name the cache may contain. Nothing else is ever read or written. */
const CACHE_FILE_NAMES: ReadonlySet<string> = new Set(
  [...GTFS_FILES, ...TIMETABLE_FILES].flatMap((file) => [file, `${file}.tmp`]).concat("meta.json"),
);

/**
 * Resolve a cache file path, refusing any name outside the fixed allowlist
 * and any result that would land outside the cache directory.
 */
export function cacheFilePath({ cacheDir, fileName }: CacheFilePathProps): string {
  if (!CACHE_FILE_NAMES.has(fileName)) {
    throw new Error(`Refusing to access unexpected cache file "${fileName}"`);
  }
  const fullPath = join(cacheDir, fileName);
  const fromCacheDir = relative(cacheDir, fullPath);
  if (fromCacheDir.startsWith("..") || isAbsolute(fromCacheDir)) {
    throw new Error(`Refusing to access "${fullPath}" outside the cache directory`);
  }
  return fullPath;
}
