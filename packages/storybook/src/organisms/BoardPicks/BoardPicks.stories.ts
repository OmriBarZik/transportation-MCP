import BoardPicks from "@transit/brand/organisms/BoardPicks.astro";
import type { BoardPicksProps } from "@transit/brand/organisms/BoardPicks/board-picks.types.ts";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/BoardPicks", component: BoardPicks } satisfies AstroMeta;

/** Open the choices, and go to another time: then there is a way back. */
export const TryIt = tryIt({
  blank: "BoardPicks",
  args: { open: true, now: true },
  data: ({ args: { open, now }, words }) => {
    const { hoursOfDay, toNow, days, hours } = words.view;
    return {
      asks: [
        { $: { "aria-expanded": String(open) }, label: now ? words.now : hoursOfDay },
        { label: words.allLines },
      ],
      toNow: !now && toNow,
      choices: open && {
        rows: [days, hours].map(({ name, labels }) => ({
          $: { "aria-label": name },
          chips: labels.map((label) => ({
            $: { "aria-pressed": String(!now && (label === days.labels[1] || label === "14:00")) },
            $text: label,
          })),
        })),
      },
    };
  },
});

/** Nothing open, the days and hours, and the lines. */
export const Open = looks(({ words: { now, allLines, view } }) => {
  const { days, hours, lines, hoursOfDay, toNow } = view;
  const closed: BoardPicksProps = { asks: [{ label: now }, { label: allLines }] };
  const time: BoardPicksProps = {
    asks: [{ label: hoursOfDay, open: true }, { label: allLines }],
    toNow,
    choices: [
      {
        name: days.name,
        chips: days.labels.map((label, index) => ({ label, picked: index === 1 })),
      },
      {
        name: hours.name,
        chips: hours.labels.map((label) => ({ label, picked: label === "14:00" })),
      },
    ],
  };
  const line: BoardPicksProps = {
    asks: [{ label: now }, { label: allLines, open: true }],
    choices: [
      {
        name: lines.name,
        chips: [
          { label: allLines, picked: true },
          ...lines.labels.map((label) => ({ label, picked: false })),
        ],
      },
    ],
  };
  return place({
    component: Box,
    props: { class: "stack wide" },
    content: [closed, time, line].map((props) => place({ component: BoardPicks, props })),
  });
});
