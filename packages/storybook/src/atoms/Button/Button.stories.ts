import Button from "@transit/brand/atoms/Button.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Atoms/Button", component: Button } satisfies AstroMeta;

/** Point at it or press Tab to see how it answers. */
export const TryIt = tryIt({
  blank: "Button",
  args: { look: "filled" },
  argTypes: { look: { name: "look", control: "inline-radio", options: ["filled", "outlined"] } },
  data: ({ args: { look }, words }) => ({ $: { class: `button ${look}` }, $text: words.showAll }),
});

/** `filled` is the one thing to do on a screen; `outlined` is everything else. */
export const Looks = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "beside" },
    content: [
      place({
        component: Button,
        props: { look: "filled", href: "#start" },
        content: words.start,
      }),
      place({ component: Button, content: words.showAll }),
    ],
  }),
);
