/** What the full screen says in one of the view's languages. */
export type FullScreenLanguageCase = {
  language: "en" | "he";
  /** The names of the buttons that open and leave it. */
  open: string;
  leave: string;
  /** Its rows, soonest first. */
  rows: string[];
};
