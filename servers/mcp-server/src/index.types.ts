import type { TransitService } from "./service.ts";
import type { Counter, Metrics } from "@transit/metrics";
import type { Logger } from "@transit/logger";
import type { Config } from "./config.types.ts";
import type { Server } from "bun";

export type HandleMcpRequestOptions = {
  service: TransitService;
  toolCalls: Counter;
  logger: Logger;
  request: Request;
};

export type WarmGtfsOptions = { service: TransitService; logger: Logger };

export type ScheduleBackupsOptions = { service: TransitService; config: Config; logger: Logger };

export type StopOnSignalOptions = { server: Server<undefined>; metrics: Metrics; logger: Logger };
