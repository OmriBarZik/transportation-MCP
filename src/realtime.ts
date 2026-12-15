import { Config } from "./config.js";
import { CurlbusProvider } from "./sources/curlbus.js";
import { MotSiriProvider } from "./sources/siri.js";
import { RealtimeProvider, StopMonitoringResult, StopNotFoundError } from "./sources/realtime-types.js";
import { TtlCache } from "./util/cache.js";

/**
 * Picks the real-time source:
 *  - "siri":    MOT SIRI directly (requires MOT_SIRI_API_KEY + whitelisted IP)
 *  - "curlbus": public curlbus.app proxy of the same MOT SIRI feed
 *  - "auto":    SIRI when a key is configured, falling back to curlbus on error
 */
export class RealtimeService {
  private readonly providers: RealtimeProvider[];
  private readonly cache: TtlCache<StopMonitoringResult>;

  constructor(cfg: Config, private readonly log: (m: string) => void = () => {}) {
    const siri = cfg.motSiriKey ? new MotSiriProvider(cfg.motSiriUrl, cfg.motSiriKey) : undefined;
    const curlbus = new CurlbusProvider(cfg.curlbusUrl);
    if (cfg.realtimeProvider === "siri") {
      if (!siri) throw new Error("TRANSIT_REALTIME_PROVIDER=siri requires MOT_SIRI_API_KEY");
      this.providers = [siri];
    } else if (cfg.realtimeProvider === "curlbus") {
      this.providers = [curlbus];
    } else {
      this.providers = siri ? [siri, curlbus] : [curlbus];
    }
    this.cache = new TtlCache(cfg.realtimeCacheSeconds * 1000);
  }

  get providerNames(): string[] {
    return this.providers.map((p) => p.name);
  }

  async getStopVisits(stopCode: string, previewMinutes: number): Promise<StopMonitoringResult> {
    // Always request a generous window so the cache can serve different filters.
    const window = Math.max(previewMinutes, 90);
    return this.cache.get(`${stopCode}`, async () => {
      let lastErr: unknown;
      for (const p of this.providers) {
        try {
          return await p.getStopVisits(stopCode, { previewMinutes: window });
        } catch (err) {
          if (err instanceof StopNotFoundError) throw err;
          lastErr = err;
          this.log(`Real-time provider ${p.name} failed: ${(err as Error).message}`);
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
    });
  }
}
