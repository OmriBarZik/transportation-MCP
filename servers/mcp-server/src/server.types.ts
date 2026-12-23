import type { Metrics, Counter } from "@transit/metrics";
import type { TransitService } from "./service.ts";

export type CreateToolCallCounterProps = { metrics: Metrics; service: TransitService };

export type CreateServerProps = { service: TransitService; toolCalls?: Counter };
