import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";

/** `search_stops`: find stop codes by name, city or coordinates. */
export const searchStops = defineTool({
  name: "search_stops",
  title: "Search stops & stations",
  description:
    "Find bus stops, train stations and light-rail stations in Israel by name (Hebrew or English, e.g. 'עזריאלי' / 'Azrieli'), street, city, or by proximity to coordinates. Returns stop_code values used by every other tool. Tip: names are usually '<street>/<cross street>' or '<landmark>/<street>'.",
  view: true,
  input: type({
    "query?": documented(
      type("string <= 200"),
      "Free text: stop name, landmark, street, or a stop code.",
    ),
    "city?": documented(
      type("string <= 200"),
      "Filter by city, Hebrew or English (e.g. 'תל אביב', 'Haifa').",
    ),
    "lat?": documented(type("29 <= number <= 34"), "Latitude for proximity search."),
    "lon?": documented(type("34 <= number <= 36"), "Longitude for proximity search."),
    "radius_m?": documented(
      type("0 < number <= 5000"),
      "Radius in metres for proximity search (default 500, or 2000 when combined with query).",
    ),
    "limit?": documented(type("1 <= number.integer <= 100"), "Max results (default 15)."),
  }),
  run: async (service, args) => await service.searchStops(args),
});
