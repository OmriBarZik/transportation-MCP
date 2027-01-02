export type BoardTableProps = {
  /** What the table is, only read out: "Live arrivals". */
  caption?: string;
  /** The word of each of the three columns, only read out: the line, where it goes, and when. */
  headers?: readonly [string, string, string];
};
