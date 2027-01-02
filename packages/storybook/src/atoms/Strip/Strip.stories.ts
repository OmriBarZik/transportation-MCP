import Strip from "@transit/brand/atoms/Strip.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

const MODES = ["bus", "rail", "light_rail", "share_taxi"];
const BUSY = { planned: [1, 7, 12, 18, 23, 29, 34, 40, 45, 51, 56], live: [1, 8, 13] };

export default { title: "Atoms/Strip", component: Strip } satisfies AstroMeta;

/** Change the minutes and see it draw. A view sets the same two attributes. */
export const TryIt = tryIt({
  blank: "Strip",
  args: { mode: "bus", planned: BUSY.planned.join(" "), live: BUSY.live.join(" ") },
  argTypes: { mode: { name: "mode", control: "inline-radio", options: MODES } },
  data: ({ args: { mode, planned, live } }) => ({ $: { class: mode, planned, live } }),
});

/** An ordinary hour: a bus every 15 minutes, and two of them on their way. */
export const AnHour = looks(() =>
  place({ component: Strip, props: { mode: "bus", planned: [2, 17, 32, 47], live: [5, 17] } }),
);

/** The colour is the mode, the same in light and dark. */
export const EveryMode = looks(() =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: MODES.map((mode) => place({ component: Strip, props: { mode, ...BUSY } })),
  }),
);

/** Only the timetable: no vehicle is seen yet, so there is no hole. */
export const TimetableOnly = looks(() =>
  place({ component: Strip, props: { mode: "rail", planned: [18], live: [] } }),
);

/** The ends of the hour: a vehicle that is here now, and one that comes in 60 minutes. */
export const Edges = looks(() =>
  place({ component: Strip, props: { mode: "bus", planned: [0, 60], live: [0, 60] } }),
);
