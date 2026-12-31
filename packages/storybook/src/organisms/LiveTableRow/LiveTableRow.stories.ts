import LiveTableRow from "@transit/brand/organisms/LiveTableRow.astro";
import BoardTable from "@transit/brand/organisms/BoardTable.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { arrivals } from "../../drawing/rows.ts";

export default { title: "Organisms/LiveTableRow", component: LiveTableRow } satisfies AstroMeta;

/** Move the arrival past the planned minute, and the hole on the strip moves away from its mark. */
export const TryIt = tryIt({
  blank: "LiveTableRow",
  args: { number: "5", planned: 9, minutes: 12 },
  data: ({ args: { number, planned, minutes }, words }) => ({
    rows: {
      $class: "bus tap",
      stub: { number },
      to: {
        name: { open: { place: words.destination } },
        notes: [words.operator],
        after: { times: [{ comma: null, clock: "17:42", gone: null }] },
      },
      time: {
        $class: "live",
        minutes,
        clock: {
          moved: planned === minutes ? null : { planned: `17:${String(planned).padStart(2, "0")}` },
          expected: `17:${String(minutes).padStart(2, "0")}`,
        },
        states: null,
      },
      strip: { $: { planned: `${planned} 42`, live: String(minutes) } },
    },
  }),
});

/** One that opens its trip, one that moved, one that was cancelled, and one from the timetable alone. */
export const EveryState = looks(({ words }) =>
  place({
    component: BoardTable,
    props: { headers: words.view.liveHeaders },
    content: arrivals(words).map((row) =>
      place({ component: LiveTableRow, props: { ...row, words: words.parts } }),
    ),
  }),
);
