import TOKENS from "@transit/brand/tokens/tokens.css?raw";
import Box from "../drawing/Box.astro";
import { looks, place } from "../drawing/drawing.ts";
import type { AstroMeta } from "../drawing/drawing.types.ts";

/** The names of the colours, read from the stylesheet itself. */
const COLOURS = [...TOKENS.matchAll(/--([a-z-]+): (?:#|light-dark)/g)].map((match) => match[1]);

export default { title: "Tokens", component: Box } satisfies AstroMeta;

/**
 * Every colour, by the name CSS uses. The stock is a mode's ticket colour, and
 * stays the same in the dark, with black ink on it.
 */
export const Colours = looks(() =>
  place({
    component: Box,
    props: { class: "stack" },
    content: COLOURS.map((name) =>
      place({
        component: Box,
        props: { as: "p", class: "swatch" },
        content: [
          place({ component: Box, props: { as: "i", style: `background: var(--${name})` } }),
          place({ component: Box, props: { as: "bdi" }, content: `--${name}` }),
        ],
      }),
    ),
  }),
);

/**
 * Karantina is for headlines only, and never for a number: its 8 and 0 look the
 * same. Miriam Libre is everything else.
 */
export const Type = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [
      place({ component: Box, props: { as: "p", class: "display" }, content: words.headline }),
      place({ component: Box, props: { as: "p" }, content: words.text }),
      place({
        component: Box,
        props: { as: "p" },
        content: place({ component: Box, props: { as: "strong" }, content: words.text }),
      }),
    ],
  }),
);
