import StatusNote from "@transit/brand/molecules/StatusNote.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/StatusNote", component: StatusNote } satisfies AstroMeta;

/** Pick how old the data is, and whether there is something to press. */
export const TryIt = tryIt({
  blank: "StatusNote",
  args: { age: "old", action: true },
  argTypes: {
    age: { name: "age", control: "inline-radio", options: ["live", "aging", "old", "timetable"] },
  },
  data: ({ args: { age, action }, words: { view } }) => {
    const status = view.status.find((one) => (one.age ?? "timetable") === age) ?? view.status[0];
    return {
      lead: { $class: age, $text: status.lead },
      stop: status.lead?.endsWith(".") ? " " : ". ",
      text: status.text,
      action: action && view.failed.action,
    };
  },
});

/** Live, late, not there, and the timetable alone. */
export const EveryKind = looks(({ words: { view } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: view.status.map((status) => place({ component: StatusNote, props: status })),
  }),
);

/** With no frame, over the rows of a board: late, and not there. */
export const Plain = looks(({ words: { view } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: view.status
      .slice(1, 3)
      .map((status) => place({ component: StatusNote, props: { ...status, plain: true } })),
  }),
);
