import Chip from "@transit/brand/atoms/Chip.astro";
import ChipRow from "@transit/brand/molecules/ChipRow.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/ChipRow", component: ChipRow } satisfies AstroMeta;

/** The page tells the row on which side more hides, and that edge fades. */
export const TryIt = tryIt({
  blank: "ChipRow",
  args: { chips: 24, moreBefore: false, moreAfter: true },
  data: ({ args: { chips, moreBefore, moreAfter } }) => ({
    $: {
      class: ["fading", moreBefore && "more-before", moreAfter && "more-after"]
        .filter(Boolean)
        .join(" "),
    },
    chips: Array.from({ length: chips }, (_empty, index) => index * 7 + 5),
  }),
});

/** A row too long for the page scrolls, and fades at the edge where more hides. */
export const Fading = looks(() =>
  place({
    component: ChipRow,
    props: { moreAfter: true, tabindex: 0 },
    content: Array.from({ length: 24 }, (_empty, index) =>
      place({ component: Chip, content: String(index * 7 + 5) }),
    ),
  }),
);
