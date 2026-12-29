/** What the board says in one of its languages. */
export type BoardLanguageCase = {
  language: "en" | "he";
  direction: "ltr" | "rtl";
  title: string;
  /** The first line's row, and the second's. */
  soonest: string;
  after: string;
  /** The name of the button to the later hours, what they are called, and the way back. */
  later: string;
  timetable: string;
  toNow: string;
};
