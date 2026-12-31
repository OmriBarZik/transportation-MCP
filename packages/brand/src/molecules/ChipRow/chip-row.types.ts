export type ChipRowProps = {
  /** The element: `ul` when the chips are links in a list, each in an `li` of its own. */
  as?: "div" | "ul";
  /** Something hides before the first chip in sight, so that edge fades. */
  moreBefore?: boolean;
  /** Something hides after the last chip in sight, so that edge fades. */
  moreAfter?: boolean;
};
