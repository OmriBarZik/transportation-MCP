import { getDataSourcesStatus } from "./get-data-sources-status.ts";
import { getLineSchedule } from "./get-line-schedule.ts";
import { getLineStops } from "./get-line-stops.ts";
import { getLineVehicles } from "./get-line-vehicles.ts";
import { getNearbyDepartures } from "./get-nearby-departures.ts";
import { getRouteTimes } from "./get-route-times.ts";
import { getStop } from "./get-stop.ts";
import { getServiceAlerts } from "./get-service-alerts.ts";
import { getStopArrivals } from "./get-stop-arrivals.ts";
import { getStopLines } from "./get-stop-lines.ts";
import { getStopSchedule } from "./get-stop-schedule.ts";
import { getTrip } from "./get-trip.ts";
import { listOperators } from "./list-operators.ts";
import { refreshLineMap } from "./refresh-line-map.ts";
import { refreshRoutes } from "./refresh-routes.ts";
import { refreshStopBoard } from "./refresh-stop-board.ts";
import { refreshTrip } from "./refresh-trip.ts";
import { searchLines } from "./search-lines.ts";
import { searchStops } from "./search-stops.ts";
import { showLineMap } from "./show-line-map.ts";
import { showRoutes } from "./show-routes.ts";
import { showStopView } from "./show-stop-view.ts";
import type { TransitTool } from "./tool.types.ts";

/** Every tool, in the order clients list them. */
export const TOOLS: readonly TransitTool[] = [
  searchStops,
  getStop,
  getStopArrivals,
  getNearbyDepartures,
  getStopSchedule,
  getStopLines,
  searchLines,
  getLineStops,
  getLineSchedule,
  getTrip,
  getLineVehicles,
  getRouteTimes,
  getServiceAlerts,
  listOperators,
  getDataSourcesStatus,
  showStopView,
  showLineMap,
  showRoutes,
  refreshStopBoard,
  refreshTrip,
  refreshLineMap,
  refreshRoutes,
];
