import type { AlternatesOfProps } from "./sitemap.types.ts";
import { PAGES, PAGE_KINDS, pagePath } from "./pages.ts";

/** Text safe inside XML. */
function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** The `hreflang` links of one page: the page in each language, Hebrew as `x-default`. */
function alternatesOf({ siteUrl, kind }: AlternatesOfProps): string {
  const versions = PAGES.filter((page) => page.kind === kind);
  return [
    ...versions.map((page) => ({ hreflang: page.language, href: siteUrl + page.path })),
    { hreflang: "x-default", href: siteUrl + pagePath({ language: "he", kind }) },
  ]
    .map(
      ({ hreflang, href }) =>
        `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${escapeXml(href)}"/>`,
    )
    .join("\n");
}

/**
 * The sitemap: every page in `PAGES`, each listing its versions in the other
 * language (`hreflang`), so search engines show visitors the page in their language.
 */
export function renderSitemap(siteUrl: string): string {
  const urls = PAGE_KINDS.flatMap((kind) =>
    PAGES.filter((page) => page.kind === kind).map(
      (page) =>
        `  <url>\n    <loc>${escapeXml(siteUrl + page.path)}</loc>\n${alternatesOf({ siteUrl, kind })}\n  </url>`,
    ),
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
