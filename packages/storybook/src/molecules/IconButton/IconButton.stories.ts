import IconButton from "@transit/brand/molecules/IconButton.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/IconButton", component: IconButton } satisfies AstroMeta;

/** Type its name: it shows when a mouse rests on the button. */
export const TryIt = tryIt({
  blank: "IconButton",
  args: { label: "Full screen" },
  data: ({ args: { label } }) => ({ $: { "aria-label": label, title: label } }),
});

/** To the full screen, back from it, and with no edge. */
export const BothWays = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "beside" },
    content: [
      place({ component: IconButton, props: { icon: "enlarge", label: words.view.fullScreen } }),
      place({ component: IconButton, props: { icon: "shrink", label: words.view.leaveFull } }),
      place({
        component: IconButton,
        props: { icon: "enlarge", label: words.view.fullScreen, quiet: true },
      }),
    ],
  }),
);
