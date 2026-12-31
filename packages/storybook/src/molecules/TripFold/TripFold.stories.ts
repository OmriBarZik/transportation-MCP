import TripFold from "@transit/brand/molecules/TripFold.astro";
import TripLine from "@transit/brand/organisms/TripLine.astro";
import TripStop from "@transit/brand/organisms/TripStop.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/TripFold", component: TripFold } satisfies AstroMeta;

/** Type how many are folded. */
export const TryIt = tryIt({
  blank: "TripFold",
  args: { text: "" },
  data: ({ args: { text }, words: { view } }) => ({
    folds: { unfold: text || view.trip.moreStops },
  }),
});

/** Between two stops, as on a long line. */
export const Folded = looks(({ words: { destination, board, view } }) =>
  place({
    component: TripLine,
    props: { mode: "bus" },
    content: [
      place({ component: TripStop, props: { name: board.name, time: { clock: "17:07" } } }),
      place({ component: TripFold, props: { text: view.trip.moreStops } }),
      place({ component: TripStop, props: { name: destination, time: { clock: "17:31" } } }),
    ],
  }),
);
