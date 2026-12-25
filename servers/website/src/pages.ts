import { LANGUAGES } from "./interactions.ts";
import type { Language } from "./interactions.types.ts";
import type { PagePathProps, PageKind, SitePage } from "./pages.types.ts";

export const PAGE_KINDS: readonly PageKind[] = ["home", "privacy", "accessibility"];

/** Each language's home page; every other page of the language is under it. */
const HOMES: Record<Language, string> = { he: "/", en: "/en" };

/** The address of a page in a language: `/`, `/privacy`, `/en`, `/en/privacy`… */
export function pagePath({ language, kind }: PagePathProps): string {
  if (kind === "home") {
    return HOMES[language];
  }
  return `${HOMES[language].replace(/\/$/, "")}/${kind}`;
}

/**
 * Every HTML page the site serves, the one list the routes, the sitemap, the
 * cache purge and the accessibility check all come from.
 */
export const PAGES: readonly SitePage[] = PAGE_KINDS.flatMap((kind) =>
  LANGUAGES.map((language) => ({ language, kind, path: pagePath({ language, kind }) })),
);

/** An address in each language that doesn't exist, for checking the 404 page. */
export const MISSING_PATHS: readonly string[] = ["/missing", "/en/missing"];

/** Every address axe checks: each page, and the 404 page in each language. */
export const A11Y_PATHS: readonly string[] = [...PAGES.map((page) => page.path), ...MISSING_PATHS];
