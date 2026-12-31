import Heading from "@transit/brand/atoms/Heading.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Atoms/Heading", component: Heading } satisfies AstroMeta;

/** Type any words, and pick how loud they are. While the box is empty, the example shows. */
export const TryIt = tryIt({
  blank: "Heading",
  args: { text: "", look: "heading" },
  argTypes: {
    look: { name: "look", control: "inline-radio", options: ["headline", "heading", "title"] },
  },
  data: ({ args: { text, look }, words }) => ({
    $: { class: look },
    $text: text || words.headline,
  }),
});

/** From the loudest to the quietest. The last one may hold a number, because it is in Miriam Libre. */
export const EveryLook = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [
      place({
        component: Heading,
        props: { level: 1, look: "headline" },
        content: words.headline,
      }),
      place({ component: Heading, content: words.headline }),
      place({ component: Heading, props: { level: 3, look: "title" }, content: words.text }),
    ],
  }),
);
