import RouteTimes from "@transit/brand/molecules/RouteTimes.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/RouteTimes", component: RouteTimes } satisfies AstroMeta;

/** Cancel the first ride, and both times are crossed out. */
export const TryIt = tryIt({
  blank: "RouteTimes",
  args: { leaves: "17:13", arrives: "18:00", age: "live", cancelled: false },
  argTypes: { age: { name: "age", control: "inline-radio", options: ["live", "aging", "old"] } },
  data: ({ args: { leaves, arrives, age, cancelled } }) => ({
    $class: cancelled ? "cancelled" : "",
    day: null,
    leaves: { $class: age, $text: leaves },
    arrives,
    cancelled,
  }),
});

/** The timetable alone, a first ride that is live, both with older data, tomorrow, and cancelled. */
export const EveryState = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [
      {},
      { leavesAge: "live" },
      { leavesAge: "aging", arrivesAge: "old" },
      { day: words.view.route.tomorrow },
      { cancelled: true },
    ].map((props) =>
      place({
        component: RouteTimes,
        props: { leaves: "17:13", arrives: "18:00", ...props, words: words.parts },
      }),
    ),
  }),
);
