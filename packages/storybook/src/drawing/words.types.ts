import type { StatusNoteProps } from "@transit/brand/molecules/StatusNote/status-note.types.ts";
import type { LiveTableRowWords } from "@transit/brand/organisms/LiveTableRow/live-table-row.types.ts";

/** The words a story shows, in one language. */
export type Words = {
  now: string;
  hour: string;
  /** What the components say around the data, by their `data-word` names. */
  parts: LiveTableRowWords;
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
  /** What only the views in a chat app say. */
  view: ViewWords;
};

type ViewWords = {
  fullScreen: string;
  leaveFull: string;
  /** A stop with a number in its name. */
  numberedStop: string;
  /** Under a stop's name: its number, and where the board looks. */
  about: string;
  nextHour: string;
  earlier: string;
  later: string;
  day: string;
  otherDay: string;
  /** Live, late, not there, and the timetable alone. */
  status: readonly [StatusNoteProps, ...StatusNoteProps[]];
  empty: { why: string; next: string; action: string; none: string };
  failed: { why: string; action: string };
  live: string;
  liveHeaders: readonly [string, string, string];
  planned: string;
  plannedHeaders: readonly [string, string, string];
  platform: string;
  nextDay: string;
  dropOff: string;
  upToDate: string;
  cancelled: string;
};
