import TimeBar from "@transit/brand/molecules/TimeBar.astro";
import Box from "../../drawing/Box.astro";
import { looks, ltr, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/TimeBar", component: TimeBar } satisfies AstroMeta;

/** Clear the hours of a step, and the step goes. */
export const TryIt = tryIt({
  blank: "TimeBar",
  args: { earlier: "06:00–08:00", later: "09:00–11:00" },
  data: ({ args: { earlier, later }, words: { view, now } }) => ({
    range: now,
    day: view.nextHour,
    earlier: earlier ? { caption: view.earlier, hours: ltr(earlier) } : null,
    later: later ? { caption: view.later, hours: ltr(later) } : null,
  }),
});

/** Live, a timetable that reaches into another day, and a board with nothing after it. */
export const Hours = looks(({ words: { view, now } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      {
        range: now,
        day: view.nextHour,
        earlier: { caption: view.earlier, hours: ltr("06:00–08:00") },
        later: { caption: view.later, hours: ltr("09:00–11:00") },
      },
      {
        range: ltr("22:00–24:00"),
        day: view.day,
        earlier: { caption: view.earlier, hours: ltr("20:00–22:00") },
        later: { caption: `${view.later} · ${view.otherDay}`, hours: ltr("00:00–02:00") },
      },
      {
        range: ltr("22:00–24:00"),
        day: view.day,
        earlier: { caption: view.earlier, hours: ltr("20:00–22:00") },
      },
    ].map((props) => place({ component: TimeBar, props })),
  }),
);
