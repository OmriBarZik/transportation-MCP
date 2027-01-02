import Icon from "@transit/brand/atoms/Icon.astro";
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

/** Each with its vehicle over the number. A train and light rail share a drawing. */
export const WithVehicle = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "beside" },
    content: [
      { mode: "bus", number: "5", icon: "bus" },
      { mode: "rail", number: "186", icon: "train" },
      { mode: "light_rail", number: "R1", icon: "train" },
      { mode: "share_taxi", number: "16", icon: "taxi" },
    ].map(({ icon, ...props }) =>
      place({
        component: Stub,
        props: { ...props, line: words.parts.line, class: SIZE },
        content: place({ component: Icon, props: { name: icon } }),
      }),
    ),
  }),
);
