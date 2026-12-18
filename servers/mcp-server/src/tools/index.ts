import { registerGetDataSourcesStatus } from "./get-data-sources-status.ts";
import { registerGetLineSchedule } from "./get-line-schedule.ts";
import { registerGetLineStops } from "./get-line-stops.ts";
import { registerGetLineVehicles } from "./get-line-vehicles.ts";
import { registerGetStop } from "./get-stop.ts";
import { registerGetStopArrivals } from "./get-stop-arrivals.ts";
import { registerGetStopLines } from "./get-stop-lines.ts";
import { registerGetStopSchedule } from "./get-stop-schedule.ts";
import { registerListOperators } from "./list-operators.ts";
import { registerSearchLines } from "./search-lines.ts";
import { registerSearchStops } from "./search-stops.ts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { TransitService } from "../service.ts";

/** Register every tool, in the order clients list them. */
export function registerTools(server: McpServer, service: TransitService): void {
  registerSearchStops(server, service);
  registerGetStop(server, service);
  registerGetStopArrivals(server, service);
  registerGetStopSchedule(server, service);
  registerGetStopLines(server, service);
  registerSearchLines(server, service);
  registerGetLineStops(server, service);
  registerGetLineSchedule(server, service);
  registerGetLineVehicles(server, service);
  registerListOperators(server, service);
  registerGetDataSourcesStatus(server, service);
}
