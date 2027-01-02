import RouteRide from "@transit/brand/molecules/RouteRide.astro";
import TripLine from "@transit/brand/organisms/TripLine.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/RouteRide", component: RouteRide } satisfies AstroMeta;

/** A train or a bus, with data of any age. */
export const TryIt = tryIt({
  blank: "RouteRide",
  args: { train: true, age: "live" },
  argTypes: { age: { name: "age", control: "inline-radio", options: ["live", "aging", "old"] } },
  data: ({ args: { train, age }, words: { view } }) => ({
    rides: {
      $class: train ? "rail" : "bus",
      bus: !train,
      taxi: null,
      train,
      opens: {
        line: train ? view.route.trainLine : view.route.busLine,
        about: train ? view.route.trainAbout : view.route.busAbout,
        runs: { $class: age, $text: view.route.onTime },
      },
      plain: null,
    },
  }),
});

/** A train that reports, a bus that hasn't left yet, a share taxi, and a light rail that opens nothing. */
export const Rides = looks(({ words: { view, parts } }) => {
  const { route } = view;
  return place({
    component: TripLine,
    content: [
      {
        mode: "rail",
        line: route.trainLine,
        about: route.trainAbout,
        runs: route.onTime,
        age: "live",
      },
      { mode: "bus", line: route.busLine, about: route.busAbout, runs: route.planned },
      { mode: "share_taxi", line: route.taxiLine, about: route.busAbout, runs: route.planned },
      { mode: "light_rail", line: route.trainLine, about: route.trainAbout, runs: route.planned },
    ].map((props, index) =>
      place({ component: RouteRide, props: { ...props, opens: index < 3, words: parts } }),
    ),
  });
});
