/** A tool result, what a reader taps in it, and the trip the server answers with ("none": it fails). */
export type Tapped = { fixture: string; taps: string[]; trip: string };

/** One way a person may see the view: a page of it, a width, a language and a theme. */
export type Visit = Tapped & {
  width: number;
  language: "he" | "en";
  scheme: "light" | "dark";
};

export type CheckVisitProps = Visit & { origin: string };

export type ViewPageProps = { fixture: string; trip: string; language: string; scheme: string };

export type CheckResizeProps = { origin: string; fixture: string };

export type CheckFlowProps = { origin: string; language: string };
