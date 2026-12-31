import TripVehicle from "@transit/brand/molecules/TripVehicle.astro";
import TripLine from "@transit/brand/organisms/TripLine.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/TripVehicle", component: TripVehicle } satisfies AstroMeta;

/** On its own trip it says "here", and as one of several it is a button. */
export const TryIt = tryIt({
  blank: "TripVehicle",
  args: { train: false, several: true },
  data: ({ args: { train, several }, words: { view } }) => ({
    $class: train ? "rail" : "bus",
    vehicles: {
      bus: !train,
      train,
      here: several
        ? null
        : { lead: view.trip.here, says: { $class: "live", $text: view.trip.runs } },
      opens: several && { ride: { $class: "live", kind: view.trip.kind, says: view.trip.runs } },
      plain: null,
    },
  }),
});

/** On its own trip, one of several with data of each age, and one that opens nothing. */
export const Kinds = looks(({ words: { view, parts } }) =>
  place({
    component: TripLine,
    props: { mode: "bus" },
    content: [
      { here: view.trip.here, age: "live" },
      { kind: view.trip.kind, age: "live", opens: true },
      { kind: view.trip.kind, age: "aging", opens: true },
      { kind: view.trip.kind, age: "old", mode: "rail" },
    ].map((props) =>
      place({ component: TripVehicle, props: { ...props, says: view.trip.runs, words: parts } }),
    ),
  }),
);
