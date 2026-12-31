import type { Mode } from "../../tokens/mode.types.ts";

export type QuestionProps = {
  /** The element: `div` on its own, `li` in a list. */
  as?: "div" | "li";
  /** The line it is about. The question says it too, so a screen reader skips the ticket. */
  number?: string | number;
  /** The kind of transport, which is the ticket's colour. */
  mode?: Mode;
  /** The question, in a rider's own words. */
  question?: string;
  /** What comes back, in a few words. */
  answer?: string;
};
