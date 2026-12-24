import type { TransitService } from "./service.ts";
import type { Counter, Metrics } from "@transit/metrics";
import type { LogShipper, Logger } from "@transit/logger";
import type { Config } from "./config.types.ts";
import type { Server } from "bun";

export type HandleMcpRequestProps = {
  service: TransitService;
  toolCalls: Counter;
  logger: Logger;
  request: Request;
};

export type WarmGtfsProps = { service: TransitService; logger: Logger };

export type ScheduleBackupsProps = { service: TransitService; config: Config; logger: Logger };

export type StopOnSignalProps = {
  server: Server<undefined>;
  metrics: Metrics;
  logs: LogShipper;
  logger: Logger;
};

export type HealthcheckProps = { url?: string; timeoutMs: number };
