import TripLine from "@transit/brand/organisms/TripLine.astro";
import TripFold from "@transit/brand/molecules/TripFold.astro";
import TripVehicle from "@transit/brand/molecules/TripVehicle.astro";
import TripStop from "@transit/brand/organisms/TripStop.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/TripLine", component: TripLine } satisfies AstroMeta;

/** Move the vehicle along its stops: a hole for each one it passed. */
export const TryIt = tryIt({
  blank: "TripLine",
  args: { passed: 2, stops: 5 },
  data: ({ args: { passed, stops }, words: { site, view } }) => ({
    $class: "bus",
    $rows: Array.from({ length: stops }, (_empty, index) => {
      const isGone = index < passed;
      const time = `17:${String(index * 4 + 2).padStart(2, "0")}`;
      const stop = {
        $class: isGone ? "gone" : "",
        mark: { $: { class: isGone ? "hole" : "ahead" } },
        opens: { about: null, name: `${site.links[index % 3]} ${index + 1}`, notes: null },
        plain: null,
        time: !isGone && { $class: "live", moved: null, clock: time },
        was: isGone && time,
      };
      const bus = {
        taxi: null,
        train: null,
        here: { lead: view.trip.here, says: { $class: "live", $text: view.trip.runs } },
        opens: null,
        plain: null,
      };
      return index === passed - 1
        ? [
            ["stops", stop],
            ["vehicles", bus],
          ]
        : [["stops", stop]];
    }).flat(),
  }),
});

/** The passed stops folded, the bus, and what is still ahead. */
export const OnItsWay = looks(({ words: { board, destination, parts, view } }) => {
  const live = { words: parts, opens: true };
  return place({
    component: TripLine,
    props: { mode: "bus" },
    content: [
      place({ component: TripFold, props: { text: view.trip.passedStops } }),
      place({
        component: TripStop,
        props: { ...live, name: view.numberedStop, was: "17:04", punched: true, look: "gone" },
      }),
      place({
        component: TripVehicle,
        props: { here: view.trip.here, says: view.trip.runs, age: "live" },
      }),
      place({
        component: TripStop,
        props: {
          ...live,
          name: board.name,
          about: view.trip.yourStop,
          time: { clock: "17:12", planned: "17:09", age: "live" },
          look: "yours",
        },
      }),
      place({ component: TripFold, props: { text: view.trip.moreStops } }),
      place({
        component: TripStop,
        props: {
          ...live,
          name: destination,
          about: view.trip.lastStop,
          time: { clock: "17:31", age: "live" },
        },
      }),
    ],
  });
});
