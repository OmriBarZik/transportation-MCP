/** What a line's map says in one of the view's languages. */
export type MapLanguageCase = {
  language: "en" | "he";
  title: string;
  /** Parts of its text. */
  shows: string[];
  /** The name of the map itself, for screen readers. */
  map: string;
};
