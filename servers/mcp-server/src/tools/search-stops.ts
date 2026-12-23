import { type } from "arktype";
import { defineTool, documented } from "./tool.ts";

/** `search_stops`: find stop codes by name, city or coordinates. */
export const searchStops = defineTool({
  name: "search_stops",
  title: "Search stops & stations",
  description:
    "Find bus stops, train stations and light-rail stations in Israel by name (Hebrew or English, e.g. 'עזריאלי' / 'Azrieli'), street, city, or by proximity to coordinates. Returns stop_code values used by every other tool. Tip: names are usually '<street>/<cross street>' or '<landmark>/<street>'.",
  input: type({
    "query?": documented({
      schema: type("string <= 200"),
      description: "Free text: stop name, landmark, street, or a stop code.",
    }),
    "city?": documented({
      schema: type("string <= 200"),
      description: "Filter by city, Hebrew or English (e.g. 'תל אביב', 'Haifa').",
    }),
    "lat?": documented({
      schema: type("29 <= number <= 34"),
      description: "Latitude for proximity search.",
    }),
    "lon?": documented({
      schema: type("34 <= number <= 36"),
      description: "Longitude for proximity search.",
    }),
    "radius_m?": documented({
      schema: type("0 < number <= 5000"),
      description:
        "Radius in metres for proximity search (default 500, or 2000 when combined with query).",
    }),
    "limit?": documented({
      schema: type("1 <= number.integer <= 100"),
      description: "Max results (default 15).",
    }),
  }),
  run: async ({ service, args }) => await service.searchStops(args),
});
