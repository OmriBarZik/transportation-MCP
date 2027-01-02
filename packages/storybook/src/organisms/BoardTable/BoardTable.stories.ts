import BoardRow from "@transit/brand/organisms/BoardRow.astro";
import BoardTable from "@transit/brand/organisms/BoardTable.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { arrivals, departures } from "../../drawing/rows.ts";

export default { title: "Organisms/BoardTable", component: BoardTable } satisfies AstroMeta;

/** Pick how many buses are on their way. */
export const TryIt = tryIt({
  blank: "BoardTable",
  args: { rows: 3 },
  data: ({ args: { rows }, words: { view } }) => ({
    caption: view.live,
    headers: view.liveHeaders.map((word) => ({ word })),
    rows: Array.from({ length: rows }, (_empty, index) => ({
      $class: "bus",
      stub: { number: index * 7 + 5, bus: true, taxi: false, train: false },
      to: { name: view.place, notes: [view.city] },
      time: { $class: "live", minutes: index * 9 + 4, clock: null, states: null },
    })),
  }),
});

/** Every bus and train on its way: two that moved, one from the timetable alone, and one that was cancelled. */
export const Live = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { caption: words.view.live, headers: words.view.liveHeaders },
    content: arrivals(words).map((row) =>
      place({ component: BoardRow, props: { ...row, words: words.parts } }),
    ),
  }),
);

/** A timetable: one row for each departure. */
export const Planned = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { caption: words.view.planned, headers: words.view.plannedHeaders },
    content: departures(words).map((row) =>
      place({ component: BoardRow, props: { ...row, words: words.parts } }),
    ),
  }),
);
