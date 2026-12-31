import LiveBoard from "@transit/brand/organisms/LiveBoard.astro";
import TicketCard from "@transit/brand/organisms/TicketCard.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";
import { exampleRows } from "../../drawing/rows.ts";

export default { title: "Organisms/TicketCard", component: TicketCard } satisfies AstroMeta;

/** Type any headline, and take the date away. While the box is empty, the example shows. */
export const TryIt = tryIt({
  blank: "TicketCard",
  args: { headline: "", updated: false },
  data: ({ args: { headline, updated }, words }) => ({
    headline: headline || words.headline,
    lead: words.card.lead,
    updated: updated ? words.card.updated : null,
    action: words.start,
  }),
});

/** In one piece, as on a page of words. */
export const Whole = looks(({ words }) =>
  place({
    component: TicketCard,
    props: {
      headline: words.headline,
      ...words.card,
      action: { href: "#start", text: words.start },
    },
  }),
);

/** With a board past the dotted line, as on the home page. */
export const WithBoard = looks(({ words }) => ({
  ...place({
    component: TicketCard,
    props: {
      headline: words.headline,
      lead: words.card.lead,
      action: { href: "#start", text: words.start },
    },
  }),
  slots: {
    tear: place({
      component: LiveBoard,
      props: { ...words.board, scale: words, words: words.parts, rows: exampleRows(words) },
    }),
  },
}));
