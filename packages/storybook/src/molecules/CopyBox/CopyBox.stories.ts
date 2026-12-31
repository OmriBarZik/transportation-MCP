import CopyBox from "@transit/brand/molecules/CopyBox.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

const ADDRESS = "https://transit.example.org/mcp";
const COMMAND = `claude mcp add --scope user --transport http israel-transit ${ADDRESS}`;

export default { title: "Molecules/CopyBox", component: CopyBox } satisfies AstroMeta;

/** Type any text. The button copies nothing here: the page that holds it has the script. */
export const TryIt = tryIt({
  blank: "CopyBox",
  args: { text: ADDRESS },
  data: ({ args: { text }, words }) => ({ text, copy: words.copy.button }),
});

/** An address, a command too long for one line, and a box on a page where no script runs. */
export const Texts = looks(({ words: { copy } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      place({ component: CopyBox, props: { text: ADDRESS, ready: true, ...copy } }),
      place({ component: CopyBox, props: { text: COMMAND, ready: true, ...copy } }),
      place({ component: CopyBox, props: { text: ADDRESS, ...copy } }),
    ],
  }),
);
