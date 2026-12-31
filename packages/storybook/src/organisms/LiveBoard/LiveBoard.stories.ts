import LiveBoard from "@transit/brand/organisms/LiveBoard.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { exampleRows, missedRow } from "../../drawing/rows.ts";

export default { title: "Organisms/LiveBoard", component: LiveBoard } satisfies AstroMeta;

/** Pick how many lines the stop has. */
export const TryIt = tryIt({
  blank: "LiveBoard",
  args: { name: "", rows: 3 },
  data: ({ args: { name, rows }, words }) => ({
    name: name || words.board.name,
    area: words.board.area,
    scale: { $: { now: words.now, hour: words.hour } },
    rows: Array.from({ length: rows }, (_empty, index) => ({
      $: { class: "row bus" },
      stub: { number: index * 7 + 5 },
      to: { name: words.destination, notes: [words.operator] },
      time: {
        $: { class: "time live" },
        minutes: index * 9 + 4,
        clock: { moved: null, expected: `17:${String(index * 9 + 4).padStart(2, "0")}` },
      },
      strip: { $: { planned: String(index * 9 + 2), live: String(index * 9 + 4) } },
    })),
    note: words.board.note,
  }),
});

/** Three lines: one on time, one late with older data, and one from the timetable alone. */
export const AnHour = looks(({ words }) =>
  place({
    component: LiveBoard,
    props: { ...words.board, scale: words, words: words.parts, rows: exampleRows(words) },
  }),
);

/** One line needs no hour across the top. Here its bus never came. */
export const OneLine = looks(({ words }) =>
  place({
    component: LiveBoard,
    props: { name: words.board.name, words: words.parts, rows: [missedRow(words)] },
  }),
);
