import { silentLogger } from "@transit/logger";
import type { Logger } from "@transit/logger";
import { errorMessage } from "./errors.ts";
import { CurlbusProvider } from "./sources/curlbus.ts";
import { StopNotFoundError } from "./sources/realtime-errors.ts";
import { MotSiriProvider } from "./sources/siri.ts";
import { Cache } from "./util/cache.ts";
import { HttpError } from "./util/http.ts";
import { toIsraelHHMM } from "./util/time.ts";
import type { RealtimeProvider, StopMonitoringResult } from "./sources/realtime.types.ts";
import type {
  RealtimeServiceProps,
  GetStopVisitsProps,
  QueryProvidersProps,
  SelectProvidersProps,
} from "./realtime.types.ts";

/**
 * How long a provider that refused us (HTTP 403 or 429) is left alone. Asking
 * again at once only adds to whatever made it refuse, and costs a round trip
 * before every fallback answer.
 */
export const REFUSED_COOLDOWN_MS = 5 * 60_000;

/** Statuses that mean "stop asking for now", not "this request failed". */
const REFUSED_STATUSES = new Set([403, 429]);

/** Order of providers to try for a configured mode. */
function selectProviders({ config, fallback }: SelectProvidersProps): RealtimeProvider[] {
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
  if (config.realtimeProvider === "stride") {
    if (!fallback) {
      throw new Error("TRANSIT_REALTIME_PROVIDER=stride needs the Stride provider");
    }
    return [fallback];
  }
  return [siri, curlbus, fallback].filter((provider) => provider !== undefined);
}

/**
 * Picks the real-time source and caches per stop:
 *  - "siri":    MOT SIRI directly (requires MOT_SIRI_API_KEY + whitelisted IP)
 *  - "curlbus": the curlbus-relay server (public curlbus.app proxy of the same feed)
 *  - "stride":  estimates from Open Bus Stride's recorded vehicle positions only
 *  - "auto":    SIRI when a key is configured, then curlbus, then Stride, each on the one before failing
 *
 * A provider that refuses us (403/429) is skipped for `REFUSED_COOLDOWN_MS`.
 */
export class RealtimeService {
  private readonly providers: RealtimeProvider[];
  private readonly cache: Cache<StopMonitoringResult>;
  private readonly logger: Logger;
  private readonly now: () => number;
  /** Provider name → when it may be asked again, after it refused us. */
  private readonly refusedUntil = new Map<string, number>();

  constructor({ config, fallback, logger = silentLogger(), now = Date.now }: RealtimeServiceProps) {
    this.providers = selectProviders({ config, fallback });
    this.now = now;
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
  }: GetStopVisitsProps): Promise<StopMonitoringResult> {
    const window = Math.max(previewMinutes, 90);
    return await this.cache.get({
      key: stopCode,
      loader: async () => await this.queryProviders({ stopCode, window }),
    });
  }

  /**
   * Try each provider in order; an unknown stop is final, other errors fall
   * through. Providers resting after a refusal are skipped.
   */
  private async queryProviders({
    stopCode,
    window,
  }: QueryProvidersProps): Promise<StopMonitoringResult> {
    let lastError: unknown;
    const now = this.now();
    for (const provider of this.providers) {
      const until = this.refusedUntil.get(provider.name) ?? 0;
      if (until > now) {
        lastError ??= new Error(
          `${provider.name} refused our requests; asking it again after ${toIsraelHHMM(new Date(until))}`,
        );
        continue;
      }
      try {
        return await provider.getStopVisits({ stopCode, previewMinutes: window });
      } catch (error) {
        if (error instanceof StopNotFoundError) {
          throw error;
        }
        lastError = error;
        if (error instanceof HttpError && REFUSED_STATUSES.has(error.status)) {
          this.refusedUntil.set(provider.name, now + REFUSED_COOLDOWN_MS);
          this.logger.warn("real-time provider refused us; resting it", {
            provider: provider.name,
            status: error.status,
            minutes: REFUSED_COOLDOWN_MS / 60_000,
          });
          continue;
        }
        this.logger.warn("real-time provider failed", {
          provider: provider.name,
          error: errorMessage(error),
        });
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
