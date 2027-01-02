export type BoardPicksProps = {
  /** A button for each thing that can be picked. It says what is picked now: "Now", or "All lines". */
  asks?: readonly BoardAsk[];
  /** The way back to the live times, when the board shows others. */
  toNow?: string;
  /** What there is to pick under the open button: a row of chips for each part of it, such as the days and the hours. */
  choices?: readonly BoardChoices[];
};

/** One thing that can be picked, and whether its choices show. */
export type BoardAsk = { label: string; open?: boolean };

/** A row of chips. Its name is only read out. */
export type BoardChoices = { name: string; chips: readonly BoardChoice[] };

export type BoardChoice = { label: string; picked?: boolean };
