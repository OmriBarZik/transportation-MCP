import Destination from "@transit/brand/molecules/Destination.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/Destination", component: Destination } satisfies AstroMeta;

/** Type any name, however long. While a box is empty, the example shows. */
export const TryIt = tryIt({
  blank: "Destination",
  args: { to: "", note: "" },
  data: ({ args: { to, note }, words }) => ({
    name: to || words.destination,
    notes: [note || words.operator],
  }),
});

/** Where it goes, with the operator under it. A long name takes two lines on a phone. */
export const Names = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [
      place({
        component: Destination,
        props: { to: words.destination, notes: [{ text: words.operator }] },
      }),
      place({
        component: Destination,
        props: {
          to: words.longDestination,
          notes: [{ text: words.operator }, { text: words.aging, age: "aging" }],
        },
      }),
    ],
  }),
);
