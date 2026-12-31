import Icon from "@transit/brand/atoms/Icon.astro";
import Box from "../../drawing/Box.astro";
import { looks, place } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Atoms/Icon", component: Icon } satisfies AstroMeta;

/** Every icon there is, by the name that picks it. */
export const EveryIcon = looks(() =>
  place({
    component: Box,
    props: { class: "stack" },
    content: ["bus", "train", "back", "forward", "enlarge", "shrink"].map((name) =>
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
