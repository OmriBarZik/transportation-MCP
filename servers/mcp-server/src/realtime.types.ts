import type { Config } from "./config.types.ts";
import type { RealtimeProvider } from "./sources/realtime.types.ts";
import type { Logger } from "@transit/logger";

export type RealtimeServiceProps = {
  config: Config;
  /** Tried last in "auto" mode, and alone in "stride" mode (the Stride estimates). */
  fallback?: RealtimeProvider;
  logger?: Logger;
};

export type SelectProvidersProps = { config: Config; fallback?: RealtimeProvider };

export type QueryProvidersProps = { stopCode: string; window: number; lineRefs?: string[] };

export type GetStopVisitsProps = {
  stopCode: string;
  previewMinutes: number;
  /** The only lines the caller wants: a source that reads line by line reads just these. */
  lineRefs?: string[];
};
