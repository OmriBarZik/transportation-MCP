import { type } from "arktype";
import { documented } from "../tools/tool.ts";
import { definePrompt } from "./prompt.ts";

/** `plan-trip`: guide the model to plan a trip with the raw tools. */
export const planTrip = definePrompt({
  name: "plan-trip",
  title: "Plan a trip with live data",
  description:
    "Guide the model to plan a public-transport trip between two places using the raw tools.",
  args: type({
    from: documented({ schema: type("string"), description: "Origin (place, address, or stop)" }),
    to: documented({ schema: type("string"), description: "Destination" }),
    "when?": documented({ schema: type("string"), description: "Departure time (default: now)" }),
  }),
  render: ({ from, to, when }) => {
    const departure = when ? ` departing ${when}` : " leaving now";
    return `Plan a public transport trip in Israel from "${from}" to "${to}"${departure}.\n\nApproach: (1) search_stops near the origin and destination; (2) get_stop_lines for candidate origin stops and destination stops and look for common line_refs; (3) confirm direction/order with get_line_stops; (4) if there's no direct line, look for a transfer stop shared by lines from each side; (5) check each ride with get_stop_schedule and to_stop, then pass the 1–3 ways that make sense to get_route_times, each as its walks and rides: it gives their next departures, arrivals and changes as the vehicles run now. Present them with walking, waiting, ride time and transfers, say which one you suggest and why, and that the routes are your own suggestion.`;
  },
});
