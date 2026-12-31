import Surface from "./Surface.astro";
import type {
  AstroStory,
  DrawProps,
  Look,
  Piece,
  PlaceProps,
  PlacedComponent,
  TryItProps,
} from "./drawing.types.ts";
import { drawBlank } from "./try-it.client.js";
import { WORDS } from "./words.ts";

/** Every look a component has, in the order a story and its picture show them. */
const LOOKS: readonly Look[] = [
  { language: "he", theme: "light" },
  { language: "he", theme: "dark" },
  { language: "en", theme: "light" },
  { language: "en", theme: "dark" },
];

/** A component with its props, and what goes inside it. */
export function place({ component, props = {}, content = "" }: PlaceProps): PlacedComponent {
  return { component, props, slots: { default: content } };
}

/**
 * A story that Astro draws, in all four looks. On GitHub Pages it is a finished
 * drawing, so it shows every look at once instead of following the toolbar.
 */
export function looks<Args = object>(draw: (props: DrawProps<Args>) => Piece): AstroStory<Args> {
  return {
    decorators: [
      (_story, { args }) =>
        LOOKS.map((look) =>
          place({
            component: Surface,
            props: look,
            content: draw({ args, words: WORDS[look.language] }),
          }),
        ),
    ],
  };
}

/**
 * The story to play with: a script fills the component's blank, the way a view
 * does, so its controls and the toolbar work on GitHub Pages too.
 */
export function tryIt<Args extends object>({
  blank,
  args,
  argTypes = {},
  data,
}: TryItProps<Args>): AstroStory<Args> {
  return {
    // Not the Astro component, or the plugin would draw it once and switch its controls off.
    component: `blank ${blank}`,
    args,
    argTypes,
    render: (current, { globals }) => {
      const picked: Look = {
        language: globals["language"] === "en" ? "en" : "he",
        theme: globals["theme"] === "dark" ? "dark" : "light",
      };
      return drawBlank({
        name: blank,
        looks: (globals["looks"] === "all" ? LOOKS : [picked]).map((look) => {
          const words = WORDS[look.language];
          return { look, words: words.parts, data: data({ args: current, words }) };
        }),
      });
    },
  };
}
