import RouteSummary from "@transit/brand/organisms/RouteSummary.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/RouteSummary", component: RouteSummary } satisfies AstroMeta;

/** Bring the minutes down to 0, and words take their place. */
export const TryIt = tryIt({
  blank: "RouteSummary",
  args: { minutes: 8, tight: false },
  data: ({ args: { minutes, tight }, words: { view } }) => ({
    from: view.route.from,
    times: {
      day: null,
      leaves: { $class: "live", $text: "17:13" },
      arrives: "18:00",
      cancelled: null,
    },
    facts: view.route.facts,
    warning: tight && { text: view.route.tightShort },
    when: {
      lead: minutes > 0 ? view.route.leavesIn : view.route.leaveNow,
      count: minutes > 0 && { minutes },
    },
  }),
});

/** In a few minutes, now, on the way, tomorrow, and cancelled. */
export const EveryState = looks(({ words: { cancelled, parts, view } }) => {
  const { route } = view;
  const times = { leaves: "17:13", arrives: "18:00" };
  return place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      { times: { ...times, leavesAge: "live" }, lead: route.leavesIn, minutes: 8 },
      { times, lead: route.leaveNow, warning: route.tightShort },
      { times: { ...times, arrivesAge: "aging" }, lead: route.thereIn, minutes: 31 },
      { times: { ...times, day: route.tomorrow } },
      { times: { ...times, cancelled: true }, lead: cancelled },
    ].map((props) =>
      place({
        component: RouteSummary,
        props: { from: route.from, facts: route.facts, ...props, words: parts },
      }),
    ),
  });
});
