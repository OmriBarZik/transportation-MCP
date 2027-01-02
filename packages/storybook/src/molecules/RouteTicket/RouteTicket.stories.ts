import RouteTicket from "@transit/brand/molecules/RouteTicket.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import { trainAndBus, twoBuses } from "../../drawing/route.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/RouteTicket", component: RouteTicket } satisfies AstroMeta;

/** Make the train longer, and the bus gives it room. */
export const TryIt = tryIt({
  blank: "RouteTicket",
  args: { train: 24, bus: 7, walk: 2 },
  data: ({ args: { train, bus, walk }, words: { view } }) => ({
    $rows: [
      [
        "rides",
        {
          $class: "rail",
          $: { style: `--long: ${train}` },
          bus: null,
          taxi: null,
          kind: view.route.train,
          number: null,
        },
      ],
      ["walks", { minutes: walk, says: view.route.walk }],
      [
        "rides",
        {
          $class: "bus",
          $: { style: `--long: ${bus}` },
          taxi: null,
          train: null,
          kind: view.route.bus,
          number: 2,
        },
      ],
    ],
  }),
});

/** A train and a bus, two buses, one light rail alone, a share taxi, a cancelled train, and four rides. */
export const Routes = looks(({ words }) => {
  const { route } = words.view;
  const bus = { mode: "bus", kind: route.bus } as const;
  return place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      trainAndBus(words),
      twoBuses(words),
      [{ mode: "light_rail", kind: route.train, minutes: 18 } as const],
      [{ mode: "share_taxi", kind: route.taxi, number: 16, minutes: 31 } as const],
      trainAndBus(words).map((part) => ("kind" in part ? { ...part, cancelled: true } : part)),
      [
        { ...bus, number: 16, minutes: 9 },
        { ...bus, number: 1802, minutes: 14 },
        ...trainAndBus(words),
      ],
    ].map((parts) => place({ component: RouteTicket, props: { parts } })),
  });
});
