import type { Content } from "../content.types.ts";

export type DocumentProps = {
  content: Content;
  title: string;
  /** What search engines show. Only for a page they may list, so not for a 404. */
  description?: string;
  /** This page in the other language. */
  otherPath: string;
  /** List the home page's sections in the header: only on the home page itself. */
  sections?: boolean;
};

/** Every template takes all the words of one language. */
export type TemplateProps = { content: Content };

export type PolicyProps = TemplateProps & { kind: "privacy" | "accessibility" };
