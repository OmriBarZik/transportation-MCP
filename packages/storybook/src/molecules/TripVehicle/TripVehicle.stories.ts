import TripVehicle from "@transit/brand/molecules/TripVehicle.astro";
import TripLine from "@transit/brand/organisms/TripLine.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/TripVehicle", component: TripVehicle } satisfies AstroMeta;

/** On its own trip it says "here", and as one of several it is a button. */
export const TryIt = tryIt({
  blank: "TripVehicle",
  args: { mode: "bus", several: true },
  argTypes: {
    mode: { name: "mode", control: "inline-radio", options: ["bus", "rail", "share_taxi"] },
  },
  data: ({ args: { mode, several }, words: { view } }) => ({
    $class: mode,
    vehicles: {
      bus: mode === "bus",
      taxi: mode === "share_taxi",
      train: mode === "rail",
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

/** The drawing of each kind, on its own line: a bus, a train for everything on rails, and a share taxi. */
export const EveryDrawing = looks(({ words: { view, parts } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: (["bus", "rail", "light_rail", "share_taxi"] as const).map((mode) =>
      place({
        component: TripLine,
        props: { mode },
        content: place({
          component: TripVehicle,
          props: { mode, says: view.trip.runs, age: "live", words: parts },
        }),
      }),
    ),
  }),
);
