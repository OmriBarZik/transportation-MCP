import Warning from "@transit/brand/molecules/Warning.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/Warning", component: Warning } satisfies AstroMeta;

/** A change that is tight, or one that is missed. */
export const TryIt = tryIt({
  blank: "Warning",
  args: { missed: false },
  data: ({ args: { missed }, words: { view } }) => ({
    text: missed ? view.route.missed : view.route.tight,
  }),
});

/** A few words, one line, and one too long for a phone. */
export const Lengths = looks(({ words: { view } }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [view.route.tightShort, view.route.tight, view.route.missed].map((text) =>
      place({ component: Warning, props: { text } }),
    ),
  }),
);
