import type { App, CountedLink } from "./interactions.types.ts";

/** Kinds of vehicle, as in the MCP server's answers. Each has its own card colour. */
export type Mode = "bus" | "rail" | "light_rail";

/** A step for adding the server. `link` turns `text`'s `{…}` part into a link. */
export type Step = {
  text: string;
  link?: { href: string; name: CountedLink };
  /** The text to copy belongs to this step. */
  copy?: true;
};

export type AppGuide = {
  steps: Step[];
  /** What the copy button copies, for its spoken name: "the address for Claude". */
  copies: string;
  note?: string;
};

export type Question = { line: string; mode: Mode; question: string; answer: string };

/** One row of the sample board. */
export type BoardRow = {
  line: string;
  mode: Mode;
  to: string;
  vehicle: string;
};

export type Section = { title: string; text: string };

/** Every word on the page, in one language. */
export type Content = {
  direction: "rtl" | "ltr";
  /** This page in the other language, named in that language. */
  other: { language: "he" | "en"; name: string; path: string };
  title: string;
  description: string;
  skip: string;
  navigation: string;
  headline: string;
  lead: string;
  start: string;
  add: { title: string; text: string; pick: string; steps: string; firstQuestion: string };
  copy: { button: string; done: string; failed: string };
  apps: Record<App, AppGuide>;
  ask: { title: string; questions: Question[] };
  data: { title: string; sources: Section[] };
  privacy: { title: string; paragraphs: string[] };
  accessibility: { title: string; text: string; link: string };
  footer: { text: string; code: string };
  board: {
    title: string;
    area: string;
    note: string;
    line: string;
    now: string;
    hour: string;
    minutes: string;
    minutesShort: string;
    live: string;
    scheduledFor: string;
    expectedAt: string;
    dataAge: Record<"aging" | "old", string>;
    rows: BoardRow[];
  };
  /** The page for an address that doesn't exist: a stop where the bus never came. */
  notFound: {
    title: string;
    headline: string;
    text: string;
    link: string;
    board: { title: string; to: string; vehicle: string; never: string; note: string };
  };
};
