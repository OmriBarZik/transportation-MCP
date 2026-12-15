import { homedir } from "node:os";
import { join } from "node:path";

export type RealtimeProviderName = "auto" | "siri" | "curlbus";

export interface Config {
  gtfsUrl: string;
  cacheDir: string;
  gtfsMaxAgeHours: number;
  realtimeProvider: RealtimeProviderName;
  motSiriUrl: string;
  motSiriKey?: string;
  curlbusUrl: string;
  strideUrl: string;
  realtimeCacheSeconds: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const provider = (env.TRANSIT_REALTIME_PROVIDER ?? "auto").toLowerCase();
  if (!["auto", "siri", "curlbus"].includes(provider)) {
    throw new Error(`TRANSIT_REALTIME_PROVIDER must be auto|siri|curlbus, got "${provider}"`);
  }
  return {
    gtfsUrl: env.GTFS_URL ?? "https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip",
    cacheDir: env.TRANSIT_CACHE_DIR ?? join(env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "israel-transit-mcp"),
    gtfsMaxAgeHours: Number(env.GTFS_MAX_AGE_HOURS ?? 24),
    realtimeProvider: provider as RealtimeProviderName,
    motSiriUrl: env.MOT_SIRI_URL ?? "http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/json",
    motSiriKey: env.MOT_SIRI_API_KEY || undefined,
    curlbusUrl: (env.CURLBUS_URL ?? "https://curlbus.app").replace(/\/$/, ""),
    strideUrl: (env.STRIDE_URL ?? "https://open-bus-stride-api.hasadna.org.il").replace(/\/$/, ""),
    realtimeCacheSeconds: Number(env.REALTIME_CACHE_SECONDS ?? 20),
  };
}
