export type HeadingProps = {
  /** Its place in the page's outline. A page has one `1`, and no level is skipped. */
  level?: 1 | 2 | 3;
  /** `headline` opens a page, `heading` opens a part of it, and `title` names one thing in a part. */
  look?: "headline" | "heading" | "title";
};
