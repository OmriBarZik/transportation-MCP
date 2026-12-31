import Chip from "@transit/brand/atoms/Chip.astro";
import ChipRow from "@transit/brand/molecules/ChipRow.astro";
import { looks, place } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/ChipRow", component: ChipRow } satisfies AstroMeta;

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
