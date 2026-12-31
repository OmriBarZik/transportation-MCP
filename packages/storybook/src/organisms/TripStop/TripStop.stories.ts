import TripStop from "@transit/brand/organisms/TripStop.astro";
import TripLine from "@transit/brand/organisms/TripLine.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/TripStop", component: TripStop } satisfies AstroMeta;

/** Clear the platform, and its line goes. A stop that was passed has a hole. */
export const TryIt = tryIt({
  blank: "TripStop",
  args: { platform: "", passed: false, yours: true },
  data: ({ args: { platform, passed, yours }, words: { board, view } }) => ({
    stops: {
      $class: `${passed ? "gone" : ""} ${yours ? "yours" : ""}`,
      mark: { $: { class: passed ? "hole" : "ahead" } },
      opens: {
        about: yours && view.trip.yourStop,
        name: board.name,
        notes: platform || null,
      },
      plain: null,
      time: !passed && { $class: "live", moved: { planned: "17:09" }, clock: "17:12" },
      was: passed && "17:09",
    },
  }),
});

/** Passed, on its way, yours, and the last one. */
export const OnATrip = looks(({ words: { board, destination, longDestination, parts, view } }) =>
  place({
    component: TripLine,
    props: { mode: "rail" },
    content: [
      { name: longDestination, was: "16:40", punched: true, look: "gone" },
      { name: view.numberedStop, time: { clock: "17:04", age: "live" }, notes: view.platform },
      {
        name: board.name,
        about: view.trip.yourStop,
        time: { clock: "17:12", planned: "17:09", age: "live" },
        look: "yours",
      },
      { name: destination, about: view.trip.lastStop, time: { clock: "17:31", age: "live" } },
    ].map((props) =>
      place({ component: TripStop, props: { ...props, words: parts, opens: true } }),
    ),
  }),
);

/** The first stop of a line, one that was picked on the map, and the last one, which opens nothing. */
export const OnALine = looks(({ words: { board, destination, longDestination, parts, view } }) =>
  place({
    component: TripLine,
    props: { mode: "bus" },
    content: [
      { name: longDestination, look: "end", was: 0, opens: true },
      { name: board.name, look: "picked", was: 12, opens: true },
      { name: destination, look: "end", was: 31, notes: view.dropOff },
    ].map((props) =>
      place({
        component: TripStop,
        props: { ...props, was: `${props.was} ${parts.inMinutes}`, words: parts },
      }),
    ),
  }),
);
