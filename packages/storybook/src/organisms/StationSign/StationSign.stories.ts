import StationSign from "@transit/brand/organisms/StationSign.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Organisms/StationSign", component: StationSign } satisfies AstroMeta;

/** Change the number of rows, and how many minutes the first one has. */
export const TryIt = tryIt({
  blank: "StationSign",
  args: { rows: 3, minutes: 0 },
  data: ({ args: { rows, minutes }, words }) => ({
    name: words.board.name,
    lead: words.view.trip.keepsUp,
    clock: "17:00",
    rows: Array.from({ length: rows }, (_empty, index) => {
      const left = minutes + index * 6;
      return {
        $class: index % 2 ? "light_rail" : "bus",
        opens: {
          stub: { number: index * 4 + 1 },
          to: index % 2 ? words.longDestination : words.destination,
          soon: { $class: "live", when: left > 0 ? left : words.now, unit: left > 0, by: null },
        },
        plain: null,
      };
    }),
  }),
});

/** A bus that is here, one in a few minutes, one with older data, and a train from the timetable. */
export const Full = looks(({ words }) =>
  place({
    component: StationSign,
    props: {
      name: words.board.name,
      lead: words.view.trip.keepsUp,
      clock: "17:00",
      words: words.parts,
      rows: [
        {
          number: 5,
          mode: "bus",
          to: words.destination,
          when: words.now,
          age: "live",
          opens: true,
        },
        {
          number: 1,
          mode: "light_rail",
          to: words.longDestination,
          when: 7,
          age: "live",
          opens: true,
        },
        { number: 18, mode: "bus", to: words.destination, when: 12, age: "aging", opens: true },
        {
          number: 759,
          mode: "rail",
          to: words.destination,
          when: "17:40",
          by: words.view.trip.timetable,
        },
      ],
    },
  }),
);
