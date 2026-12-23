import type { Config } from "./config.types.ts";
import type { Logger } from "@transit/logger";

export type RealtimeServiceProps = { config: Config; logger?: Logger };

export type QueryProvidersProps = { stopCode: string; window: number };

export type GetStopVisitsProps = { stopCode: string; previewMinutes: number };
