import type { StatusNoteProps } from "@transit/brand/molecules/StatusNote/status-note.types.ts";
import type { BoardRowWords } from "@transit/brand/organisms/BoardRow/board-row.types.ts";
import type { LineMapWords } from "@transit/brand/organisms/LineMap/line-map.types.ts";
import type { RouteSummaryWords } from "@transit/brand/organisms/RouteSummary/route-summary.types.ts";
import type { StationSignWords } from "@transit/brand/organisms/StationSign/station-sign.types.ts";
import type { YourStopWords } from "@transit/brand/organisms/YourStop/your-stop.types.ts";

/** The words a story shows, in one language. */
export type Words = {
  now: string;
  hour: string;
  /** What the components say around the data, by their `data-word` names. */
  parts: BoardRowWords & YourStopWords & LineMapWords & StationSignWords & RouteSummaryWords;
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
  /** What a board shows when it isn't now: a day and its hours. */
  hoursOfDay: string;
  toNow: string;
  days: ChipWords;
  hours: ChipWords;
  lines: ChipWords;
  /** Where a line goes, without its city. */
  place: string;
  longPlace: string;
  city: string;
  otherCity: string;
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
  trip: TripWords;
  route: RouteWords;
};

/** A row of chips: what it is, and what is on each. */
type ChipWords = { name: string; labels: readonly [string, ...string[]] };

/** What a trip, the map of a line and the full screen say. */
type TripWords = {
  back: string;
  about: string;
  yourStop: string;
  lastStop: string;
  passed: string;
  passedStops: string;
  moreStops: string;
  here: string;
  /** How a vehicle runs, and how new that is. */
  runs: string;
  kind: string;
  near: string;
  fromStart: string;
  open: string;
  openStop: string;
  map: string;
  keepsUp: string;
  timetable: string;
};

/** What a route of several rides says, and two ways to compare. */
type RouteWords = {
  pick: string;
  reason: string;
  from: string;
  tomorrow: string;
  leavesIn: string;
  leaveNow: string;
  thereIn: string;
  first: string;
  cancelled: string;
  later: string;
  tight: string;
  tightShort: string;
  missed: string;
  facts: string;
  total: string;
  walk: string;
  change: string;
  sameStop: string;
  train: string;
  trainLine: string;
  trainAbout: string;
  taxi: string;
  taxiLine: string;
  bus: string;
  busLine: string;
  busAbout: string;
  onTime: string;
  planned: string;
  stops: readonly [string, string, string, string];
};
