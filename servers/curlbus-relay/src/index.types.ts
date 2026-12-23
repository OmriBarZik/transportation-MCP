import type { Server } from "bun";
import type { Metrics } from "@transit/metrics";
import type { Logger } from "@transit/logger";

export type StopOnSignalProps = { server: Server<undefined>; metrics: Metrics; logger: Logger };

export type HealthcheckProps = { url?: string; timeoutMs: number };
