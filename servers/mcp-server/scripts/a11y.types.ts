/** One way a person may see the view: a tool result, a width, a language and a theme. */
export type Visit = {
  fixture: string;
  width: number;
  language: "he" | "en";
  scheme: "light" | "dark";
};

export type CheckVisitProps = Visit & { origin: string };

export type ViewPageProps = { fixture: string; language: string; scheme: string };

export type CheckResizeProps = { origin: string; fixture: string };
