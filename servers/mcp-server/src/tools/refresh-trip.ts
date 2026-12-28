import { defineTool } from "./tool.ts";
import { tripInput } from "./get-trip.ts";

/**
 * `refresh_trip`: the trip page of the view, opened from a row of the stop board
 * and kept up to date. Only the view calls it (MCP Apps visibility "app"), so
 * hosts leave it out of the model's tools and its calls are counted apart.
 */
export const refreshTrip = defineTool({
  name: "refresh_trip",
  title: "Refresh a trip's page",
  description:
    "Used only by the stop board view to show one trip and keep it up to date. Do not call it: use get_trip to follow a trip.",
  view: true,
  appOnly: true,
  input: tripInput,
  run: async ({ service, args }) => await service.getTrip(args),
});
