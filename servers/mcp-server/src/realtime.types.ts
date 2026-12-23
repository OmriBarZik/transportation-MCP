import type { Config } from "./config.types.ts";
import type { Logger } from "@transit/logger";

export type RealtimeServiceOptions = { config: Config; logger?: Logger };

export type QueryProvidersOptions = { stopCode: string; window: number };

export type LiveVisitsOptions = { stopCode: string; previewMinutes: number };
