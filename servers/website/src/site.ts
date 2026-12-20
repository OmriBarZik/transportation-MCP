import type { SiteConfig } from "./config.types.ts";
import css from "../public/site.css" with { type: "text" };
import enPage from "../public/en.html" with { type: "text" };
import favicon from "../public/favicon.svg" with { type: "text" };
import hePage from "../public/he.html" with { type: "text" };
import ogImagePath from "../public/og.jpg" with { type: "file" };
import type { Asset, PageLanguage } from "./site.types.ts";

/**
 * Headers on every answer. The pages have no scripts at all, take styles and
 * images only from this site, and can't be framed; nothing about the visitor
 * is sent anywhere else.
 */
const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** Escape text for an HTML attribute or element. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** The path of a page. */
function pagePath(language: PageLanguage): string {
  return language === "he" ? "/" : "/en";
}

/**
 * The `<head>` links that need the site's public address: canonical and
 * language alternates, and the social preview (Open Graph, X) with an absolute
 * image URL, which the networks require. Without an address the preview image
 * is relative, which some networks still read.
 */
function headLinks(config: SiteConfig, language: PageLanguage): string {
  const base = config.publicUrl ?? "";
  const lines = [
    `<meta property="og:image" content="${escapeHtml(`${base}/og.jpg`)}">`,
    `<meta name="twitter:image" content="${escapeHtml(`${base}/og.jpg`)}">`,
  ];
  if (config.publicUrl) {
    lines.push(
      `<link rel="canonical" href="${escapeHtml(base + pagePath(language))}">`,
      `<meta property="og:url" content="${escapeHtml(base + pagePath(language))}">`,
      `<link rel="alternate" hreflang="he" href="${escapeHtml(`${base}/`)}">`,
      `<link rel="alternate" hreflang="en" href="${escapeHtml(`${base}/en`)}">`,
      `<link rel="alternate" hreflang="x-default" href="${escapeHtml(`${base}/`)}">`,
    );
  }
  return lines.join("\n    ");
}

/** The source-code link, or nothing when no address is set. */
function sourceLink(config: SiteConfig, language: PageLanguage): string {
  if (!config.sourceUrl) {
    return "";
  }
  const label = language === "he" ? "קוד המקור" : "Source code";
  return `<a href="${escapeHtml(config.sourceUrl)}" rel="noopener">${label}</a> · `;
}

/** A page with the settings filled in. */
export function renderPage(config: SiteConfig, language: PageLanguage): string {
  const template = language === "he" ? hePage : enPage;
  const mcpUrl = config.mcpUrl ?? "https://‹MCP server address›/mcp";
  return template
    .replaceAll("{{HEAD_LINKS}}", headLinks(config, language))
    .replaceAll("{{SOURCE_LINK}}", sourceLink(config, language))
    .replaceAll("{{MCP_URL}}", escapeHtml(mcpUrl));
}

/** A response with the security headers and a cache lifetime. */
function respond(asset: Asset, status = 200): Response {
  return new Response(asset.body, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": asset.contentType,
      "Cache-Control": `public, max-age=${asset.maxAgeSeconds}`,
    },
  });
}

/** The 404 answer. */
export function notFound(): Response {
  return respond(
    {
      body: '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>לא נמצא · Not found</title><link rel="stylesheet" href="/site.css"><main class="wrap"><h1>הדף לא נמצא · Page not found</h1><p><a href="/">לדף הבית</a> · <a href="/en">Home</a></p></main></html>',
      contentType: "text/html; charset=utf-8",
      maxAgeSeconds: 60,
    },
    404,
  );
}

/**
 * Bun routes for every path the site serves. Pages are rendered once, at
 * startup, from the configuration; GET and HEAD only.
 */
export function siteRoutes(
  config: SiteConfig,
): Record<string, Record<"GET" | "HEAD", () => Response>> {
  const assets: Record<string, Asset> = {
    "/": {
      body: renderPage(config, "he"),
      contentType: "text/html; charset=utf-8",
      maxAgeSeconds: 300,
    },
    "/en": {
      body: renderPage(config, "en"),
      contentType: "text/html; charset=utf-8",
      maxAgeSeconds: 300,
    },
    "/site.css": { body: css, contentType: "text/css; charset=utf-8", maxAgeSeconds: 3600 },
    "/favicon.svg": { body: favicon, contentType: "image/svg+xml", maxAgeSeconds: 86_400 },
    "/og.jpg": { body: Bun.file(ogImagePath), contentType: "image/jpeg", maxAgeSeconds: 86_400 },
    "/robots.txt": {
      body: "User-agent: *\nAllow: /\n",
      contentType: "text/plain; charset=utf-8",
      maxAgeSeconds: 3600,
    },
    "/health": { body: "ok", contentType: "text/plain; charset=utf-8", maxAgeSeconds: 0 },
  };
  return Object.fromEntries(
    Object.entries(assets).map(([path, asset]) => {
      const handler = (): Response => respond(asset);
      return [path, { GET: handler, HEAD: handler }];
    }),
  );
}
