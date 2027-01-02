/** What the routes say in one of their languages. */
export type RoutesLanguageCase = {
  language: "en" | "he";
  ends: { from: string; to: string };
  reason: string;
  title: string;
  /** What the cards say, in their order. */
  cards: string[];
  /** The name of the first card, which opens it. */
  card: string;
  /** What is on the page of that way, from top to bottom. */
  parts: string[];
  back: string;
};
