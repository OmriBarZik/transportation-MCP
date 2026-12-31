import StopTime from "@transit/brand/molecules/StopTime.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/StopTime", component: StopTime } satisfies AstroMeta;

/** Give both times the same hour, and only one stays. */
export const TryIt = tryIt({
  blank: "StopTime",
  args: { planned: "17:09", expected: "17:12", age: "aging" },
  argTypes: { age: { name: "age", control: "inline-radio", options: ["live", "aging", "old"] } },
  data: ({ args: { planned, expected, age } }) => ({
    $class: age,
    moved: planned === expected ? null : { planned },
    clock: expected,
  }),
});

/** The timetable alone, live and on time, and one that moved with data of each age. */
export const Times = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [
      { clock: "17:07" },
      { clock: "17:07", age: "live" },
      { clock: "17:12", planned: "17:09", age: "live" },
      { clock: "17:12", planned: "17:09", age: "aging" },
      { clock: "17:12", planned: "17:09", age: "old" },
    ].map((props) => place({ component: StopTime, props: { ...props, words: words.parts } })),
  }),
);
