import type { Logger } from "@transit/logger";
import type { Metrics } from "@transit/metrics";
import type { Server } from "bun";

export type StopOnSignalProps = { server: Server<undefined>; metrics: Metrics; logger: Logger };

export type HealthcheckProps = { url?: string; timeoutMs: number };
