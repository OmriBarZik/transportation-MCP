import Chip from "@transit/brand/atoms/Chip.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Atoms/Chip", component: Chip } satisfies AstroMeta;

/** A chip that filters, picked or not. */
export const TryIt = tryIt({
  blank: "Chip",
  args: { text: "480", pressed: true },
  data: ({ args: { text, pressed } }) => ({ $: { "aria-pressed": String(pressed) }, $text: text }),
});

/** Links to one of several things: `current` marks the one on the page now. */
export const Links = looks(() =>
  place({
    component: Box,
    props: { class: "beside" },
    content: [
      place({ component: Chip, props: { href: "#claude", current: true }, content: "Claude" }),
      place({ component: Chip, props: { href: "#cursor" }, content: "Cursor" }),
    ],
  }),
);

/** Buttons that pick what a board shows: `pressed` marks the one picked. */
export const Filters = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "beside" },
    content: [
      place({ component: Chip, props: { pressed: true }, content: words.allLines }),
      place({ component: Chip, content: "5" }),
      place({ component: Chip, content: "480" }),
    ],
  }),
);
