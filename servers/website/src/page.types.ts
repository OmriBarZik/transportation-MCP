import type { BoardRow, Content, Step } from "./content.types.ts";
import type { App, Language } from "./interactions.types.ts";

export type RenderPageProps = { language: Language; mcpUrl: string };

/** When the vehicles of one row of the sample board come, in minutes from 17:00. */
export type SampleTimes = {
  /** Printed marks: the timetable. */
  planned: number[];
  /** Holes: vehicles on their way. The first is the next arrival, for the first planned time. */
  live: number[];
  freshness: "live" | "aging" | "old";
};

export type BoardRowProps = { row: BoardRow; times: SampleTimes; board: Content["board"] };

export type StepProps = { step: Step; app: App; mcpUrl: string; content: Content };

export type AppPanelProps = { app: App; mcpUrl: string; content: Content };

export type CopyTextProps = { app: App; mcpUrl: string };

export type DocumentProps = {
  language: Language;
  title: string;
  /** Tags for `<head>`, after the shared ones. */
  head?: string;
  body: string;
};

export type RenderTopProps = {
  content: Content;
  /** This page in the other language. */
  otherPath: string;
  /** List the home page's sections: only on the home page itself. */
  sections: boolean;
};

export type RenderPolicyProps = { language: Language; kind: "privacy" | "accessibility" };
