import { readEnv } from "./env.ts";
import type { Env } from "./env.ts";
import type { Config } from "./config.types.ts";

/** Strip one trailing slash so paths can be appended with `${base}/path`. */
function withoutTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/** Map validated environment variables to the service configuration. */
export function loadConfig(env: Env = readEnv()): Config {
  return {
    gtfsUrl: env.GTFS_URL,
    gtfsMaxAgeHours: env.GTFS_MAX_AGE_HOURS,
    realtimeProvider: env.TRANSIT_REALTIME_PROVIDER,
    motSiriUrl: env.MOT_SIRI_URL,
    motSiriKey: env.MOT_SIRI_API_KEY,
    curlbusRelayUrl: withoutTrailingSlash(env.CURLBUS_RELAY_URL),
    strideUrl: withoutTrailingSlash(env.STRIDE_URL),
    strideDebug: env.STRIDE_DEBUG,
    realtimeCacheSeconds: env.REALTIME_CACHE_SECONDS,
  };
}
