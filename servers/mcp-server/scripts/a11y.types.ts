import type { ViewPage } from "./view-page.types.ts";

/** One way a person may see the view: a page of it, a width, a language and a theme. */
export type Visit = ViewPage & {
  width: number;
  language: "he" | "en";
  scheme: "light" | "dark";
};

export type CheckVisitProps = Visit & { origin: string };

export type CheckResizeProps = { origin: string; fixture: string };

export type CheckFlowProps = { origin: string; language: string };
