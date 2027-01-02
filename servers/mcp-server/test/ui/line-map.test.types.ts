/** What a line's map says in one of the view's languages. */
export type MapLanguageCase = {
  language: "en" | "he";
  title: string;
  /** Parts of its text. */
  shows: string[];
  /** The name of the map itself, for screen readers. */
  map: string;
};

export type TaxiLanguageCase = {
  language: "en" | "he";
  /** Under the line's name. */
  about: string;
  /** The taxi among the stops of its line. */
  row: string;
  /** The taxi on its own trip. */
  here: string;
};
