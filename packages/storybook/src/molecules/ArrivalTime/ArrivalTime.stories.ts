import Stub from "@transit/brand/atoms/Stub.astro";
import ArrivalTime from "@transit/brand/molecules/ArrivalTime.astro";
import Destination from "@transit/brand/molecules/Destination.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/ArrivalTime", component: ArrivalTime } satisfies AstroMeta;

/** Clear the planned time for one that has not moved, and pick how old the data is. */
export const TryIt = tryIt({
  blank: "ArrivalTime",
  args: { minutes: 12, planned: "17:09", expected: "17:12", age: "aging" },
  argTypes: {
    age: { name: "age", control: "inline-radio", options: ["live", "aging", "old", "timetable"] },
  },
  data: ({ args: { minutes, planned, expected, age } }) => ({
    $: { class: `time ${age}` },
    minutes,
    clock: { moved: planned ? { planned } : null, expected },
  }),
});

/**
 * The colour is how old the data is, never how late the vehicle is: green now,
 * orange a few minutes old, red too old to rely on, and no colour for the
 * timetable alone.
 */
export const EveryAge = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "stack" },
    content: [
      { age: "live", minutes: 7, clock: "17:07" },
      { age: "aging", minutes: 12, planned: "17:09", clock: "17:12" },
      { age: "old", minutes: 25, clock: "17:25" },
      { minutes: 40, clock: "17:40" },
    ].map((props) => place({ component: ArrivalTime, props: { ...props, words: words.parts } })),
  }),
);

/** With the line's number and where it goes, as in a row of a board. */
export const InARow = looks(({ words }) =>
  place({
    component: Box,
    props: { class: "example-row bus" },
    content: [
      place({
        component: Stub,
        props: { number: "5", line: words.parts.line, class: "example-stub" },
      }),
      place({
        component: Destination,
        props: { to: words.destination, notes: [{ text: words.operator }] },
      }),
      place({
        component: ArrivalTime,
        props: { age: "live", minutes: 7, words: words.parts },
      }),
    ],
  }),
);
