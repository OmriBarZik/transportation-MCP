export type ChipProps = {
  /** An address makes it a link to one of several things. Without one it is a button that picks what a board shows. */
  href?: string;
  /** For a link: it is the thing on the page now. */
  current?: boolean;
  /** For a button: whether it is picked. */
  pressed?: boolean;
};
