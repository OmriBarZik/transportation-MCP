import LineHead from "@transit/brand/molecules/LineHead.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/LineHead", component: LineHead } satisfies AstroMeta;

/** Give it a long number, and the class `long` makes it fit. */
export const TryIt = tryIt({
  blank: "LineHead",
  args: { number: "5", mode: "bus" },
  argTypes: {
    mode: { name: "mode", control: "inline-radio", options: ["bus", "rail", "light_rail"] },
  },
  data: ({ args: { number, mode }, words }) => ({
    $class: mode,
    stub: { $class: number.length > 2 ? "long" : "", number },
    to: words.destination,
    about: words.view.trip.about,
  }),
});

/** A bus, a train with a long number, and a light rail line to a far place. */
export const Kinds = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      { number: 5, mode: "bus", to: words.destination },
      { number: 759, mode: "rail", to: words.destination },
      { number: 1, mode: "light_rail", to: words.longDestination },
    ].map((props) =>
      place({
        component: LineHead,
        props: { ...props, line: words.parts.line, about: words.view.trip.about },
      }),
    ),
  }),
);
