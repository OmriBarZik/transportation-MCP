import RouteWalk from "@transit/brand/organisms/RouteWalk.astro";
import TripLine from "@transit/brand/organisms/TripLine.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/RouteWalk", component: RouteWalk } satisfies AstroMeta;

/** A change with a walk or without one, and with time to spare or not. */
export const TryIt = tryIt({
  blank: "RouteWalk",
  args: { walk: true, tight: false },
  data: ({ args: { walk, tight }, words: { view } }) => ({
    walks: {
      foot: walk,
      says: walk ? view.route.change : view.route.sameStop,
      warning: tight && { text: view.route.tight },
    },
  }),
});

/** A walk, a change, one at the same stop, one that is tight, and one that is missed. */
export const Changes = looks(({ words: { view } }) => {
  const { route } = view;
  return place({
    component: TripLine,
    content: [
      { says: route.walk },
      { says: route.change },
      { says: route.sameStop, foot: false },
      { says: route.change, warning: route.tight },
      { says: route.change, warning: route.missed },
    ].map((props) => place({ component: RouteWalk, props })),
  });
});
