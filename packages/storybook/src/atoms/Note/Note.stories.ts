import Note from "@transit/brand/atoms/Note.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Atoms/Note", component: Note } satisfies AstroMeta;

/** Type any words. While the box is empty, the example shows. */
export const TryIt = tryIt({
  blank: "Note",
  args: { text: "" },
  data: ({ args: { text }, words }) => ({ $text: text || words.board.note }),
});

/** Quiet beside anything, and still easy to read in both themes. */
export const Quiet = looks(({ words }) => place({ component: Note, content: words.board.note }));
