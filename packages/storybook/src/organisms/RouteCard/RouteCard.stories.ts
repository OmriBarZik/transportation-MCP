import RouteCard from "@transit/brand/organisms/RouteCard.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import { exampleWays } from "../../drawing/route.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/RouteCard", component: RouteCard } satisfies AstroMeta;

/** Pick it, or make its change tight. */
export const TryIt = tryIt({
  blank: "RouteCard",
  args: { pick: true, tight: false },
  data: ({ args: { pick, tight }, words: { view } }) => ({
    $class: pick ? "picked" : "",
    pick: pick && view.route.pick,
    opens: {
      times: {
        day: null,
        leaves: { $class: "live", $text: "17:13" },
        arrives: "18:00",
        cancelled: null,
      },
    },
    total: view.route.total,
    ticket: {
      $rows: [
        ["walks", { minutes: 9, says: view.route.walk }],
        [
          "rides",
          {
            $class: "rail",
            $: { style: "--long: 24" },
            bus: null,
            taxi: null,
            kind: view.route.train,
            number: null,
          },
        ],
        ["walks", { minutes: 2, says: view.route.walk }],
        [
          "rides",
          {
            $class: "bus",
            $: { style: "--long: 7" },
            taxi: null,
            train: null,
            kind: view.route.bus,
            number: 2,
          },
        ],
      ],
    },
    facts: view.route.facts,
    merit: view.route.first,
    warning: tight && { text: view.route.tight },
    reason: pick && view.route.reason,
    cancelled: null,
    later: view.route.later,
  }),
});

/** The pick, another way with a cancelled departure, and one whose change is missed. */
export const Ways = looks(({ words }) =>
  place({
    component: Box,
    props: { as: "ol", class: "stack wide" },
    content: exampleWays(words).map((way) =>
      place({ component: RouteCard, props: { ...way, words: words.parts } }),
    ),
  }),
);
