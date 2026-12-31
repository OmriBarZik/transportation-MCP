import PlannedRow from "@transit/brand/organisms/PlannedRow.astro";
import BoardTable from "@transit/brand/organisms/BoardTable.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { departures } from "../../drawing/rows.ts";

export default { title: "Organisms/PlannedRow", component: PlannedRow } satisfies AstroMeta;

/** Clear the platform, and its line goes. */
export const TryIt = tryIt({
  blank: "PlannedRow",
  args: { number: "759", time: "17:40", platform: "3" },
  data: ({ args: { number, time, platform }, words }) => ({
    rows: {
      $class: "rail tap",
      stub: { number },
      to: { name: { open: { place: words.destination } }, notes: [words.operator] },
      time: {
        minutes: time,
        unit: null,
        clock: null,
        states: platform ? [words.view.platform.replace("3", platform)] : null,
      },
    },
  }),
});

/** A bus that opens its trip, a train with its platform, and one after midnight that only drops off. */
export const EveryState = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { headers: words.view.plannedHeaders },
    content: place({
      component: Box,
      props: { as: "tbody" },
      content: departures(words).map((row) =>
        place({ component: PlannedRow, props: { ...row, words: words.parts } }),
      ),
    }),
  }),
);
