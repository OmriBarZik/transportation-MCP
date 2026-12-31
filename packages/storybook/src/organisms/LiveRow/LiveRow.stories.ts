import LiveRow from "@transit/brand/organisms/LiveRow.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { exampleRows, missedRow } from "../../drawing/rows.ts";

export default { title: "Organisms/LiveRow", component: LiveRow } satisfies AstroMeta;

/** Move the arrival past the planned minute, and the hole on the strip moves away from its mark. */
export const TryIt = tryIt({
  blank: "LiveRow",
  args: { number: "5", planned: 9, minutes: 12 },
  data: ({ args: { number, planned, minutes }, words }) => ({
    $: { class: "row bus" },
    stub: { number },
    to: { name: words.destination, notes: [words.operator] },
    time: {
      $: { class: "time live" },
      minutes,
      clock: {
        moved: planned === minutes ? null : { planned: `17:${String(planned).padStart(2, "0")}` },
        expected: `17:${String(minutes).padStart(2, "0")}`,
      },
    },
    strip: { $: { planned: String(planned), live: String(minutes) } },
  }),
});

/** On time, late, from the timetable alone, and a bus that never came. */
export const EveryState = looks(({ words }) =>
  place({
    component: Box,
    content: [...exampleRows(words), missedRow(words)].map((row) =>
      place({ component: LiveRow, props: { as: "div", words: words.parts, ...row } }),
    ),
  }),
);
