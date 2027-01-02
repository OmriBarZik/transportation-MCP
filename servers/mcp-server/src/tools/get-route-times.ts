import { defineTool } from "./tool.ts";
import { routesInput } from "./routes.ts";

/** `get_route_times`: live times along ways that the assistant planned. */
export const getRouteTimes = defineTool({
  name: "get_route_times",
  title: "Times along routes you planned",
  description:
    "Live and planned times along one or more routes that YOU planned, each a list of walks and rides (bus, train, light rail). Use it for a trip with a change, or to compare ways to get somewhere. It finds the next departures, follows each to its end, and says whether each change works as the vehicles run now: tight, or missed, with the next ride in its place. Find the stops first (search_stops) and check that a line goes between them (get_stop_schedule with to_stop). It plans nothing and picks nothing: the routes are yours, and so is the choice between them. For one ride with no change, get_stop_arrivals with to_stop is enough. When the user asked how to get somewhere or which way is best, answer in text and then call show_routes ONCE, as the last step, with the same ways.",
  input: routesInput,
  run: async ({ service, args }) => await service.getRouteTimes(args),
});
