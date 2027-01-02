import EmptyNote from "@transit/brand/molecules/EmptyNote.astro";
import Box from "../../drawing/Box.astro";
import { looks, place, tryIt } from "../../drawing/drawing.ts";
import type { AstroMeta } from "../../drawing/drawing.types.ts";

export default { title: "Molecules/EmptyNote", component: EmptyNote } satisfies AstroMeta;

/** Clear the words for what comes next, and they go with their button. */
export const TryIt = tryIt({
  blank: "EmptyNote",
  args: { next: "14:00" },
  data: ({ args: { next }, words: { view } }) => ({
    why: view.empty.why,
    next: next ? view.empty.next.replace("14:00", next) : null,
    actions: next ? { buttons: [view.empty.action.replace("14:00", next)] } : null,
  }),
});

/** Nothing in this hour, nothing in a whole day, and a page that did not load. */
export const Reasons = looks(({ words: { view } }) =>
  place({
    component: Box,
    props: { class: "stack wide" },
    content: [
      { why: view.empty.why, next: view.empty.next, actions: [view.empty.action] },
      { why: view.empty.why, next: view.empty.none },
      { why: view.failed.why, actions: [view.failed.action] },
    ].map((props) => place({ component: EmptyNote, props })),
  }),
);

/** With no frame, where it is the only thing under a stop's name. */
export const Plain = looks(({ words: { view } }) =>
  place({
    component: EmptyNote,
    props: {
      why: view.empty.why,
      next: view.empty.next,
      actions: [view.empty.action],
      plain: true,
    },
  }),
);
