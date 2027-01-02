import BoardRow from "@transit/brand/organisms/BoardRow.astro";
import BoardTable from "@transit/brand/organisms/BoardTable.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { arrivals, departures } from "../../drawing/rows.ts";

export default { title: "Organisms/BoardRow", component: BoardRow } satisfies AstroMeta;

/** Move the arrival past the planned minute, and the planned time shows, crossed out. */
export const TryIt = tryIt({
  blank: "BoardRow",
  args: { number: "5", planned: 9, minutes: 12 },
  data: ({ args: { number, planned, minutes }, words: { view } }) => ({
    rows: {
      $class: "bus tap",
      stub: { number, bus: true, taxi: false, train: false },
      to: { name: { open: { place: view.place } }, notes: [view.city] },
      time: {
        $class: "live",
        minutes,
        clock: planned !== minutes && {
          moved: { planned: `17:${String(planned).padStart(2, "0")}` },
          expected: `17:${String(minutes).padStart(2, "0")}`,
        },
        states: null,
      },
    },
  }),
});

/** Live: one that opens its trip, two that moved, a train on time, one from the timetable alone, and one cancelled. */
export const Live = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { headers: words.view.liveHeaders },
    content: arrivals(words).map((row) =>
      place({ component: BoardRow, props: { ...row, words: words.parts } }),
    ),
  }),
);

/** From the timetable: a bus that opens its trip, a train with its platform, and one after midnight that only drops off. */
export const Planned = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { headers: words.view.plannedHeaders },
    content: departures(words).map((row) =>
      place({ component: BoardRow, props: { ...row, words: words.parts } }),
    ),
  }),
);
