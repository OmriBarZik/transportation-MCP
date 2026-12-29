/** What a trip's page says in one of the view's languages. */
export type TripLanguageCase = {
  language: "en" | "he";
  /** The name of the board's row that opens it. */
  row: RegExp;
  title: string;
  /** Parts of its text. */
  shows: string[];
  /** The way back, and what the board under it says. */
  back: string;
  board: string;
};
