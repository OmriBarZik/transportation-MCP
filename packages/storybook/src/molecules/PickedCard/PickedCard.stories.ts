import PickedCard from "@transit/brand/molecules/PickedCard.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/PickedCard", component: PickedCard } satisfies AstroMeta;

/** Pick how old the data is, and whether there is something to open. */
export const TryIt = tryIt({
  blank: "PickedCard",
  args: { age: "live", action: true },
  argTypes: { age: { name: "age", control: "inline-radio", options: ["live", "aging", "old"] } },
  data: ({ args: { age, action }, words: { view } }) => ({
    name: view.trip.near,
    says: { $class: age, $text: view.trip.runs },
    action: action && view.trip.open,
  }),
});

/** A vehicle, a stop, and a stop that opens nothing. */
export const Kinds = looks(({ words: { board, view } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      { name: view.trip.near, says: view.trip.runs, age: "live", action: view.trip.open },
      { name: board.name, says: view.trip.fromStart, action: view.trip.openStop },
      { name: board.name, says: view.trip.fromStart },
    ].map((props) => place({ component: PickedCard, props })),
  }),
);
