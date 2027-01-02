import BoardHead from "@transit/brand/molecules/BoardHead.astro";
import IconButton from "@transit/brand/molecules/IconButton.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/BoardHead", component: BoardHead } satisfies AstroMeta;

/** Type a name with a number in it, and its font changes. */
export const TryIt = tryIt({
  blank: "BoardHead",
  args: { name: "", about: "20292" },
  data: ({ args: { name, about }, words }) => {
    const text = name || words.board.name;
    return { name: { $class: /\d/.test(text) ? "" : "display", $text: text }, about };
  },
});

/** A name of words alone, one with a number in it, and one with a button beside it. */
export const Names = looks(({ words: { board, view } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      place({ component: BoardHead, props: { name: board.name, about: "20292" } }),
      place({ component: BoardHead, props: { name: view.numberedStop, about: "21472" } }),
      place({
        component: BoardHead,
        props: { name: board.name, about: view.about },
        content: place({
          component: IconButton,
          props: { icon: "enlarge", label: view.fullScreen },
        }),
      }),
    ],
  }),
);

/** The stop is what the whole screen is about: a large name, the small words under it, and a quiet button. */
export const Large = looks(({ words: { board, view } }) =>
  place({
    component: BoardHead,
    props: { name: board.name, about: view.about, large: true },
    content: place({
      component: IconButton,
      props: { icon: "enlarge", label: view.fullScreen, quiet: true },
    }),
  }),
);
