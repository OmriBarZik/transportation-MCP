import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { errorMessage } from "./errors.ts";
import { CurlbusProvider } from "./sources/curlbus.ts";
import { StopNotFoundError } from "./sources/realtime-errors.ts";
import { MotSiriProvider } from "./sources/siri.ts";
import { Cache } from "./util/cache.ts";
import type { Config } from "./config.types.ts";
import type { RealtimeProvider, StopMonitoringResult } from "./sources/realtime.types.ts";
import type {
  RealtimeServiceOptions,
  LiveVisitsOptions,
  QueryProvidersOptions,
} from "./realtime.types.ts";

/** Order of providers to try for a configured mode. */
function selectProviders(config: Config): RealtimeProvider[] {
  const siri = config.motSiriKey
    ? new MotSiriProvider({ url: config.motSiriUrl, key: config.motSiriKey })
    : undefined;
  const curlbus = new CurlbusProvider(config.curlbusRelayUrl);
  if (config.realtimeProvider === "siri") {
    if (!siri) {
      throw new Error("TRANSIT_REALTIME_PROVIDER=siri requires MOT_SIRI_API_KEY");
    }
    return [siri];
  }
  if (config.realtimeProvider === "curlbus") {
    return [curlbus];
  }
  return siri ? [siri, curlbus] : [curlbus];
}

/**
 * Picks the real-time source and caches per stop:
 *  - "siri":    MOT SIRI directly (requires MOT_SIRI_API_KEY + whitelisted IP)
 *  - "curlbus": the curlbus-relay server (public curlbus.app proxy of the same feed)
 *  - "auto":    SIRI when a key is configured, falling back to curlbus on error
 */
export class RealtimeService {
  private readonly providers: RealtimeProvider[];
  private readonly cache: Cache<StopMonitoringResult>;
  private readonly logger: Logger;

  constructor({ config, logger = silentLogger() }: RealtimeServiceOptions) {
    this.providers = selectProviders(config);
    // Buses move: live arrivals are kept for REALTIME_CACHE_SECONDS (20 s by default).
    this.cache = new Cache({ ttlMs: config.realtimeCacheSeconds * 1000, max: 2000 });
    this.logger = logger;
  }

  /** Names of the providers, in the order they are tried. */
  get providerNames(): string[] {
    return this.providers.map((provider) => provider.name);
  }

  /**
   * Live visits at a stop. Always requests a generous window (≥90 min) so the
   * per-stop cache can serve different filters.
   */
  async getStopVisits({
    stopCode,
    previewMinutes,
  }: LiveVisitsOptions): Promise<StopMonitoringResult> {
    const window = Math.max(previewMinutes, 90);
    return await this.cache.get({
      key: stopCode,
      loader: async () => await this.queryProviders({ stopCode, window }),
    });
  }

  /** Try each provider in order; an unknown stop is final, other errors fall through. */
  private async queryProviders({
    stopCode,
    window,
  }: QueryProvidersOptions): Promise<StopMonitoringResult> {
    let lastError: unknown;
    for (const provider of this.providers) {
      try {
        return await provider.getStopVisits({ stopCode, previewMinutes: window });
      } catch (error) {
        if (error instanceof StopNotFoundError) {
          throw error;
        }
        lastError = error;
        this.logger.warn("real-time provider failed", {
          provider: provider.name,
          error: errorMessage(error),
        });
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
