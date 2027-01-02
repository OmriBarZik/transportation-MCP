import TOKENS from "@transit/brand/tokens/tokens.css?raw";
import Box from "../drawing/Box.astro";
import { looks, place } from "../drawing/drawing.ts";
import type { AstroMeta } from "../drawing/drawing.types.ts";

/** The names of the tokens, read from the stylesheet itself. */
const COLOURS = [...TOKENS.matchAll(/--([a-z-]+): (?:#|light-dark)/g)].map((match) => match[1]);

const SIZES = [...TOKENS.matchAll(/--(type-[a-z-]+): /g)].map((match) => match[1]);
const SPACES = [...TOKENS.matchAll(/--(space-\d+): /g)].map((match) => match[1]);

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

/** The type sizes, by what they are for. */
export const Sizes = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: SIZES.map((name) =>
      place({
        component: Box,
        props: {
          as: "p",
          // eslint-disable-next-line transit/use-tokens -- the headline stops growing where it leaves the picture
          style: `font-size: min(var(--${name}), 4.5rem); line-height: var(--line-close)`,
          class: /^type-(head|stop)/.test(name ?? "") ? "in-display" : undefined,
        },
        content: /^type-(head|stop)/.test(name ?? "")
          ? words.headline
          : place({ component: Box, props: { as: "bdi" }, content: `--${name} 17:07` }),
      }),
    ),
  }),
);

/** The spacing steps, each as wide as it is. */
export const Spacing = looks(() =>
  place({
    component: Box,
    props: { class: "stack" },
    content: SPACES.map((name) =>
      place({
        component: Box,
        props: { as: "p", class: "beside" },
        content: [
          place({
            component: Box,
            props: { as: "i", class: "step", style: `inline-size: var(--${name})` },
          }),
          place({ component: Box, props: { as: "bdi" }, content: `--${name}` }),
        ],
      }),
    ),
  }),
);
