import Icon from "@transit/brand/atoms/Icon.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

const NAMES = ["bus", "train", "taxi", "back", "forward", "enlarge", "shrink", "walk", "warning"];

export default { title: "Atoms/Icon", component: Icon } satisfies AstroMeta;

/** An icon has no size of its own: what holds it sets one. */
export const TryIt = tryIt({
  blank: ({ name }) => `Icon-${name}`,
  args: { name: "bus", size: 48 },
  argTypes: { name: { name: "name", control: "select", options: NAMES } },
  data: ({ args: { size } }) => ({ $: { width: size, height: size } }),
});

/** Every icon there is, by the name that picks it. */
export const EveryIcon = looks(() =>
  place({
    component: Box,
    props: { class: "stack" },
    content: NAMES.map((name) =>
      place({
        component: Box,
        props: { class: "example-icon" },
        content: [
          place({ component: Icon, props: { name } }),
          place({ component: Box, props: { as: "bdi" }, content: name }),
        ],
      }),
    ),
  }),
);
