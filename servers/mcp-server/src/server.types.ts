import type { Metrics, Counter } from "@transit/metrics";
import type { TransitService } from "./service.ts";

export type CreateToolCallCounterOptions = { metrics: Metrics; service: TransitService };

export type CreateServerOptions = { service: TransitService; toolCalls?: Counter };
