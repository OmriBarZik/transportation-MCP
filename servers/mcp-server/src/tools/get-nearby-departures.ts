import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";

/** `get_nearby_departures`: what leaves around a point soon, each line at its nearest stop. */
export const getNearbyDepartures = defineTool({
  name: "get_nearby_departures",
  title: "Departures near a place",
  description:
    "What leaves near a point in the next minutes: the stops around it as one list, each line and direction once, at its nearest stop, with its next live arrivals. Answers 'what leaves near me now' in one call. Give coordinates: the user's own when the app shares them, or those of a stop or place (search_stops returns lat/lon). Each line says its stop_code and distance_m (a straight line, not a walking route); say which stop when answering. Every arrival has `trust` (live, estimated, planned or cancelled). For one known stop use get_stop_arrivals; for how to get somewhere, plan the trip yourself.",
  input: type({
    lat: documented({ schema: type("29 <= number <= 34"), description: "Latitude (WGS84)." }),
    lon: documented({ schema: type("34 <= number <= 36"), description: "Longitude (WGS84)." }),
    "radius_m?": documented({
      schema: type("50 <= number <= 1000"),
      description: "How far around the point to look, in metres (default 400).",
    }),
    "max_minutes?": documented({
      schema: type("1 <= number.integer <= 60"),
      description: "Look-ahead window in minutes (default 15).",
    }),
    "limit?": documented({
      schema: type("1 <= number.integer <= 60"),
      description: "Max lines listed, soonest first (default 25).",
    }),
  }),
  run: async ({ service, args }) => await service.getNearbyDepartures(args),
});
