import Icon from "@transit/brand/atoms/Icon.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

const NAMES = [
  "bus",
  "down",
  "train",
  "taxi",
  "back",
  "forward",
  "enlarge",
  "shrink",
  "walk",
  "warning",
];

export default { title: "Atoms/Icon", component: Icon } satisfies AstroMeta;

/** The usual size, or the small one for an icon among words. */
export const TryIt = tryIt({
  blank: ({ name }) => `Icon-${name}`,
  args: { name: "bus", small: false },
  argTypes: { name: { name: "name", control: "select", options: NAMES } },
  data: ({ args: { small } }) => ({ $: small ? { "data-size": "small" } : {} }),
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
