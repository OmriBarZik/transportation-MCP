import BoardTable from "@transit/brand/organisms/BoardTable.astro";
import LiveTableRow from "@transit/brand/organisms/LiveTableRow.astro";
import PlannedRow from "@transit/brand/organisms/PlannedRow.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { arrivals, departures } from "../../drawing/rows.ts";

export default { title: "Organisms/BoardTable", component: BoardTable } satisfies AstroMeta;

/** Pick how many lines the stop has. */
export const TryIt = tryIt({
  blank: "BoardTable",
  args: { rows: 3 },
  data: ({ args: { rows }, words }) => ({
    caption: words.view.live,
    headers: words.view.liveHeaders,
    scale: { $: { now: words.now, hour: words.hour } },
    rows: Array.from({ length: rows }, (_empty, index) => ({
      $class: "bus",
      stub: { number: index * 7 + 5 },
      to: { name: words.destination, notes: [words.operator], after: null },
      time: {
        $class: "live",
        minutes: index * 9 + 4,
        clock: { moved: null, expected: `17:${String(index * 9 + 4).padStart(2, "0")}` },
        states: null,
        side: null,
      },
      strip: { $: { planned: String(index * 9 + 2), live: String(index * 9 + 4) } },
    })),
  }),
});

/** Every line at a stop: the first with more after it, one that was cancelled, and one from the timetable alone. */
export const Live = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { caption: words.view.live, headers: words.view.liveHeaders, scale: words },
    content: arrivals(words).map((row) =>
      place({ component: LiveTableRow, props: { ...row, words: words.parts } }),
    ),
  }),
);

/** A timetable: one row for each departure. */
export const Planned = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { caption: words.view.planned, headers: words.view.plannedHeaders },
    content: place({
      component: Box,
      props: { as: "tbody" },
      content: departures(words).map((row) =>
        place({ component: PlannedRow, props: { ...row, words: words.parts } }),
      ),
    }),
  }),
);
