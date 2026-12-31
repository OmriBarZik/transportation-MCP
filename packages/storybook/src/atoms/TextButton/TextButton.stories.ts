import TextButton from "@transit/brand/atoms/TextButton.astro";
import Icon from "@transit/brand/atoms/Icon.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Atoms/TextButton", component: TextButton } satisfies AstroMeta;

/** Type what it says. */
export const TryIt = tryIt({
  blank: "TextButton",
  args: { text: "", small: false },
  data: ({ args: { text, small }, words }) => ({
    $class: small ? "small" : "",
    $text: text || words.view.trip.back,
  }),
});

/** Alone at the top of a page, and among other small words. */
export const Sizes = looks(({ words: { view } }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [
      place({
        component: TextButton,
        content: [place({ component: Icon, props: { name: "back" } }), view.trip.back],
      }),
      place({ component: TextButton, props: { small: true }, content: view.trip.moreStops }),
    ],
  }),
);
