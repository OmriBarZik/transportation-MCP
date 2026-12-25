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

/** A link in a policy section: a fixed address and its words. */
export type PolicyLink = { href: string; text: string };

/** One part of a policy page: a heading, then paragraphs, a list and links, each optional. */
export type PolicySection = {
  title: string;
  paragraphs?: string[];
  items?: string[];
  links?: PolicyLink[];
};

/** The privacy policy or the accessibility statement. */
export type PolicyPage = {
  /** Its name: the page's h1, and the footer link to it. */
  title: string;
  lead: string;
  sections: PolicySection[];
  /** "Last updated: …", written out. */
  updated: string;
  /** The link back to the home page. */
  home: string;
};

/** Every word on the page, in one language. */
export type Content = {
  direction: "rtl" | "ltr";
  /** This page in the other language, named in that language. */
  other: { language: "he" | "en"; name: string; path: string };
  title: string;
  description: string;
  skip: string;
  navigation: string;
  /** Short names for the header links to the home page's sections, so they fit on one line on a phone. */
  jump: { add: string; ask: string; data: string };
  headline: string;
  lead: string;
  start: string;
  add: { title: string; text: string; pick: string; steps: string; firstQuestion: string };
  copy: { button: string; done: string; failed: string };
  apps: Record<App, AppGuide>;
  ask: { title: string; questions: Question[] };
  data: { title: string; sources: Section[] };
  /** The privacy policy, a page of its own. */
  privacy: PolicyPage;
  /** The accessibility statement, a page of its own. */
  accessibility: PolicyPage;
  footer: {
    text: string;
    code: string;
    /** The spoken name of the footer's links. */
    links: string;
  };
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
