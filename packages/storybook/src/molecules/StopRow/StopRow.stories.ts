import StopRow from "@transit/brand/molecules/StopRow.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/StopRow", component: StopRow } satisfies AstroMeta;

/** Type what happens at the stop. While the box is empty, the example shows. */
export const TryIt = tryIt({
  blank: "StopLine",
  args: { text: "" },
  data: ({ args: { text }, words }) => ({
    stops: [{ stop: text || words.steps[0] }],
    last: { stop: words.after },
  }),
});

/** An ordinary stop, and the one that matters most. */
export const Stops = looks(({ words }) =>
  place({
    component: Box,
    props: { as: "ol" },
    content: [
      place({ component: StopRow, content: words.steps[0] }),
      place({ component: StopRow, props: { here: true }, content: words.after }),
    ],
  }),
);
