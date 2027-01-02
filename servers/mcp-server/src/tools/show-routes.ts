import { defineTool } from "./tool.ts";
import { routesView, routesViewInput } from "./routes-view.ts";

/**
 * `show_routes`: ways to get somewhere, side by side, each opening its own parts.
 * The ways and the pick are the assistant's; the times are ours.
 */
export const showRoutes = defineTool({
  name: "show_routes",
  title: "Show routes side by side",
  description:
    "Shows the routes YOU planned as cards in clients that support it, with live times, your recommendation and the reason for it. Tapping a card opens its walks, rides and changes, and each ride and stop opens too. Call it ONCE, as the LAST step, when the user asked how to get somewhere or which way is best: first get the times with get_route_times and answer in text, then call this with the same ways, depart_after and date, the names of both ends, your pick and the user's language. One way alone opens on its parts. Never call it twice in one answer or instead of the text answer, and not for a single stop's times (show_stop_view). Tell the user that the routes are your suggestion and the times are live. It keeps itself up to date for a while, so there is no need to call it again for fresh times.",
  view: true,
  input: routesViewInput,
  run: routesView,
});
