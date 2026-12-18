export type RealtimeProviderName = "auto" | "siri" | "curlbus";

export type Config = {
  gtfsUrl: string;
  gtfsMaxAgeHours: number;
  realtimeProvider: RealtimeProviderName;
  motSiriUrl: string;
  motSiriKey?: string;
  /** Base URL of the curlbus-relay server (packages/curlbus-relay). */
  curlbusRelayUrl: string;
  strideUrl: string;
  strideDebug: boolean;
  realtimeCacheSeconds: number;
};
