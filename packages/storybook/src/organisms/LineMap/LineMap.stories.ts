import LineMap from "@transit/brand/organisms/LineMap.astro";
import Box from "../../drawing/Box.astro";
import MapDrawing from "../../drawing/MapDrawing.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/LineMap", component: LineMap } satisfies AstroMeta;

/** Press it or not: what was picked takes the place of the hint. */
export const TryIt = tryIt({
  blank: "LineMap",
  args: { picked: false },
  data: ({ args: { picked }, words: { view } }) => ({
    drawing: { $: { "aria-label": view.trip.map } },
    picked: picked && {
      name: view.trip.near,
      says: { $class: "live", $text: view.trip.runs },
      action: view.trip.open,
    },
    hint: !picked,
  }),
});

/** With its hint, and with a bus that was pressed. */
export const Pressed = looks(({ words: { parts, view } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      undefined,
      { name: view.trip.near, says: view.trip.runs, age: "live", action: view.trip.open },
    ].map((picked) =>
      place({
        component: LineMap,
        props: { label: view.trip.map, viewBox: "0 0 390 200", picked, words: parts },
        content: place({ component: MapDrawing }),
      }),
    ),
  }),
);
