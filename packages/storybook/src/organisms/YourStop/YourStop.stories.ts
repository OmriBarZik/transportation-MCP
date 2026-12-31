import YourStop from "@transit/brand/organisms/YourStop.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/YourStop", component: YourStop } satisfies AstroMeta;

/** Bring the minutes down to 0, and a word takes their place. */
export const TryIt = tryIt({
  blank: "YourStop",
  args: { minutes: 7, age: "live" },
  argTypes: { age: { name: "age", control: "inline-radio", options: ["live", "aging", "old"] } },
  data: ({ args: { minutes, age }, words: { board, now } }) => ({
    name: board.name,
    when: {
      $class: age,
      minutes: minutes > 0 ? minutes : now,
      unit: minutes > 0,
      time: {
        $class: age,
        moved: { planned: "17:02" },
        clock: `17:${String(minutes + 5).padStart(2, "0")}`,
      },
    },
  }),
});

/** In a few minutes, now, on a later trip, and already passed. */
export const EveryState = looks(({ words: { board, now, parts, view } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      { minutes: 7, time: { clock: "17:12", planned: "17:09", age: "live" } },
      { minutes: now, time: { clock: "17:05", age: "aging" } },
      { time: { clock: "19:30" } },
      { passed: view.trip.passed },
    ].map((props) =>
      place({ component: YourStop, props: { ...props, name: board.name, words: parts } }),
    ),
  }),
);
