import StopRow from "@transit/brand/molecules/StopRow.astro";
import StopLine from "@transit/brand/organisms/StopLine.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/StopLine", component: StopLine } satisfies AstroMeta;

/** Pick how many stops come before the last one. */
export const TryIt = tryIt({
  blank: "StopLine",
  args: { stops: 3 },
  data: ({ args: { stops }, words }) => ({
    stops: Array.from({ length: stops }, (_empty, index) => ({
      stop: words.steps[index % words.steps.length],
    })),
    last: { stop: words.after },
  }),
});

/** Three steps, and the stop they lead to. */
export const Steps = looks(({ words }) =>
  place({
    component: StopLine,
    content: [
      ...words.steps.map((step) => place({ component: StopRow, content: step })),
      place({ component: StopRow, props: { here: true }, content: words.after }),
    ],
  }),
);
