/** What the board says in one of its languages. */
export type BoardLanguageCase = {
  language: "en" | "he";
  direction: "ltr" | "rtl";
  title: string;
  /** The first line's row, and the second's. */
  soonest: string;
  after: string;
  /** The button that opens the hours, one of them, what the board then calls itself, and the way back. */
  now: string;
  hour: string;
  timetable: string;
  toNow: string;
};
