import { LANGUAGES } from "./interactions.ts";
import type { Language } from "./interactions.types.ts";

/** Each language's page, by path. Hebrew is the default (`x-default`). */
const PAGE_PATHS: Record<Language, string> = { he: "/", en: "/en" };

/** Text safe inside XML. */
function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * The sitemap: both pages, each listing the other as its translation
 * (`hreflang`), so search engines show visitors the page in their language.
 */
export function renderSitemap(siteUrl: string): string {
  const alternates = [
    ...LANGUAGES.map((language) => ({ hreflang: language, href: siteUrl + PAGE_PATHS[language] })),
    { hreflang: "x-default", href: siteUrl + PAGE_PATHS.he },
  ]
    .map(
      ({ hreflang, href }) =>
        `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${escapeXml(href)}"/>`,
    )
    .join("\n");
  const urls = LANGUAGES.map(
    (language) =>
      `  <url>\n    <loc>${escapeXml(siteUrl + PAGE_PATHS[language])}</loc>\n${alternates}\n  </url>`,
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`;
}

/** robots.txt: everything but the internal paths and the counter is open, and where the sitemap is. */
export function renderRobots(siteUrl: string): string {
  return `User-agent: *
Disallow: /internal/
Disallow: /count/

Sitemap: ${siteUrl}/sitemap.xml
`;
}
