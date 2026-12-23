import { type } from "arktype";
import { documented, defineTool } from "./tool.ts";
import { lineRef, stopCode } from "./shared.ts";

/** `get_service_alerts`: MOT disruption notices. Listed only when the alerts feed is configured. */
export const getServiceAlerts = defineTool({
  name: "get_service_alerts",
  title: "Service alerts",
  description:
    "Current disruption notices from the Ministry of Transport: closed stops, detours, cancelled or changed lines, train works. Filter by stop, line or operator; with no filter, returns every current alert. Each alert lists the lines and stops it affects.",
  enabled: (service) => service.alerts !== undefined,
  input: type({
    "stop_code?": stopCode,
    "line_ref?": lineRef,
    "line?": documented({
      schema: type("string <= 200"),
      description: 'Line number as on the sign, e.g. "480".',
    }),
    "operator?": documented({
      schema: type("string <= 200"),
      description: "Operator name or operator_id (see list_operators).",
    }),
    "include_upcoming?": documented({
      schema: type("boolean"),
      description: "Also return alerts that start later. Default false.",
    }),
    "limit?": documented({
      schema: type("1 <= number.integer <= 100"),
      description: "Maximum alerts. Default 30.",
    }),
  }),
  run: async ({ service, args }) => await service.getServiceAlerts(args),
});
