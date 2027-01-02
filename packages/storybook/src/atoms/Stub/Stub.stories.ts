import Stub from "@transit/brand/atoms/Stub.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

/** The page around a stub sets its size, so the stories do too. */
const SIZE = "example-stub";

export default { title: "Atoms/Stub", component: Stub } satisfies AstroMeta;

/** Any line's number, on the card of any mode. */
export const TryIt = tryIt({
  blank: "Stub",
  args: { mode: "bus", number: "5" },
  argTypes: {
    mode: {
      name: "mode",
      control: "inline-radio",
      options: ["bus", "rail", "light_rail", "share_taxi"],
    },
  },
  data: ({ args: { mode, number } }) => ({ $: { class: `stub ${SIZE} ${mode}` }, number }),
});

/** Every mode, side by side. */
export const EveryMode = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "beside" },
    content: [
      { mode: "bus", number: "5" },
      { mode: "rail", number: "186" },
      { mode: "light_rail", number: "R1" },
      { mode: "share_taxi", number: "16" },
    ].map((props) =>
      place({ component: Stub, props: { ...props, line: words.parts.line, class: SIZE } }),
    ),
  }),
);
