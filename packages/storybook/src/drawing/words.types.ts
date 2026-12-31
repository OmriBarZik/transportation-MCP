import type { ArrivalTimeWords } from "@transit/brand/molecules/ArrivalTime/arrival-time.types.ts";

/** The words a story shows, in one language. */
export type Words = {
  now: string;
  hour: string;
  /** What the components say around the data, by their `data-word` names. */
  parts: ArrivalTimeWords & { line: string };
  destination: string;
  longDestination: string;
  operator: string;
  aging: string;
  old: string;
  cancelled: string;
  headline: string;
  start: string;
  showAll: string;
  allLines: string;
  text: string;
  /** Where a copy button stands: what it says, and what is said for it. */
  copy: { button: string; says: string };
  question: string;
  answer: string;
  /** Over the apps of a guide. */
  pick: string;
  /** Three steps, and what comes after them. */
  steps: readonly [string, string, string];
  after: string;
  /** What stands around a page of the website. */
  site: {
    skip: string;
    navigation: string;
    links: readonly [string, string, string];
    other: { language: "he" | "en"; text: string };
    footer: string;
    footerLinks: readonly [string, string, string];
  };
  /** What stands around a board. */
  board: { name: string; area: string; note: string; live: string; never: string };
  card: { lead: string; updated: string };
};
