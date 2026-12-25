import type { Language } from "./interactions.types.ts";

/** What a page is: the home page or one of the two policy pages. */
export type PageKind = "home" | "privacy" | "accessibility";

/** One HTML page the site serves, at its address. */
export type SitePage = { path: string; language: Language; kind: PageKind };

export type PagePathProps = { language: Language; kind: PageKind };
