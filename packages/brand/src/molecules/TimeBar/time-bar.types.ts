export type TimeBarProps = {
  /** What the board shows now: its hours, or the word "Now". */
  range?: string;
  /** Under it: the day, or how much of it the board shows. */
  day?: string;
  /** The step to what comes before. Leave it out when there is nothing there. */
  earlier?: TimeStep;
  /** The step to what comes after. */
  later?: TimeStep;
};

/** A step says where it leads before it is pressed: "Later" and "10:00–12:00". */
export type TimeStep = { caption: string; hours: string };
