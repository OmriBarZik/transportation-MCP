import { HEALTH_PATH, secure, withHsts } from "@transit/internal";
import { ASSETS, ICONS } from "./assets.ts";
import { renderNotFound, renderPage, renderPolicy } from "./page.ts";
import { PAGES } from "./pages.ts";
import { renderLlmsTxt } from "./llms.ts";
import { renderRobots, renderSitemap } from "./sitemap.ts";
import { renderGpcJson, renderSecurityTxt } from "./well-known.ts";
import { sentTypeOf } from "./sent-bytes.ts";
import type { Language } from "./interactions.types.ts";
import type {
  HtmlResponseProps,
  Icon,
  IconProps,
  TextFileProps,
  PageProps,
  RenderedPage,
  WebsiteProps,
} from "./website.types.ts";

/**
 * Sent with every page. The policy allows only this site's own files and no
 * inline script, so nothing (a proxy that adds analytics, for one) can run a
 * third party's code here, and the script can't turn text into HTML (Trusted
 * Types). `no-referrer` keeps the page's address from the
 * sites it links to.
 */
const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-cache",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  // For browsers that don't know `frame-ancestors`.
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
};

/**
 * How long Cloudflare's edge keeps a page: 6 hours. The pages are the same for
 * every visitor and change only with a deploy, which purges them
 * (deploy/purge-cache.sh). Browsers still check with every visit (`no-cache`
 * above), so a purged page reaches them at once. Cloudflare reads this header,
 * and drops it before the page reaches the browser, only where a Cache Rule makes
 * the page eligible for caching (DEPLOY.md, step 8).
 */
const EDGE_CACHE_SECONDS = 6 * 3600;

/** A whole page: kept at the edge only when `edgeCache` (never a 404). */
function htmlResponse({ status, html, edgeCache = false }: HtmlResponseProps): Response {
  return new Response(html, {
    status,
    headers: {
      ...PAGE_HEADERS,
      "Cloudflare-CDN-Cache-Control": edgeCache ? `max-age=${EDGE_CACHE_SECONDS}` : "no-store",
    },
  });
}

/** An answer with a status and no content. */
function emptyResponse(status: number): Response {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/** An icon at a fixed address: kept for a day, since its address stays when it changes. */
function iconResponse(icon: Icon): Response {
  return new Response(icon.body, {
    headers: {
      "Content-Type": icon.type,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const NOT_FOUND_HTML: Record<Language, string> = {
  he: renderNotFound("he"),
  en: renderNotFound("en"),
};

/**
 * The language of an address that doesn't exist, the way the site picks it
 * elsewhere: English under `/en`, Hebrew (the home page's) otherwise.
 */
export function languageOfPath(pathname: string): Language {
  return /^\/en(\/|$)/i.test(pathname) ? "en" : "he";
}

/** The page for a path no route matches, in one language (Hebrew unless told). */
export function notFound(language: Language = "he"): Response {
  return htmlResponse({ status: 404, html: NOT_FOUND_HTML[language] });
}

/** 405 for a method the path doesn't support. */
function methodNotAllowed(): Response {
  return emptyResponse(405);
}

/** Whether the visitor's browser asks not to be tracked (Global Privacy Control or Do Not Track). */
function asksForPrivacy(request: Request): boolean {
  return request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1";
}

/**
 * The website: one page in two languages, the files it loads, and `/count`,
 * which adds one to a total. It sets no cookie, keeps nothing about a visitor
 * and logs no request.
 */
export class Website {
  private readonly options: WebsiteProps;
  /** Every page's HTML, by address, rendered once at startup. */
  private readonly pages: ReadonlyMap<string, RenderedPage>;
  private readonly sitemap: string;
  private readonly robots: string;
  private readonly llms: string;
  private readonly gpc = renderGpcJson();

  constructor(options: WebsiteProps) {
    this.options = options;
    this.pages = new Map(
      PAGES.map((page) => [
        page.path,
        {
          language: page.language,
          html:
            page.kind === "home"
              ? renderPage({ language: page.language, mcpUrl: options.mcpUrl })
              : renderPolicy({ language: page.language, kind: page.kind }),
        },
      ]),
    );
    this.sitemap = renderSitemap(options.siteUrl);
    this.robots = renderRobots(options.siteUrl);
    this.llms = renderLlmsTxt({ siteUrl: options.siteUrl, mcpUrl: options.mcpUrl });
  }

  /**
   * Routes for `Bun.serve({ routes })`: every page in `PAGES`, then the files.
   * Every answer carries HSTS (`secure`).
   */
  routes() {
    const pages = Object.fromEntries(
      PAGES.map(({ path }) => [
        path,
        { GET: secure((request: Request) => this.page({ request, path })) },
      ]),
    );
    return {
      ...pages,
      // Docker's health probe, from inside the container: not traffic, so not counted.
      [HEALTH_PATH]: {
        GET: secure((request: Request) =>
          this.options.guard.blocks(request)
            ? notFound()
            : Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }),
        ),
      },
      // Any other internal path: the same page as a path that doesn't exist.
      "/internal/*": secure((request: Request) => {
        this.options.guard.blocks(request);
        return notFound();
      }),
      "/sitemap.xml": {
        GET: secure((request: Request) =>
          this.textFile({ request, body: this.sitemap, type: "application/xml; charset=utf-8" }),
        ),
      },
      // For language models and agents (llmstxt.org).
      "/llms.txt": {
        GET: secure((request: Request) =>
          this.textFile({ request, body: this.llms, type: "text/plain; charset=utf-8" }),
        ),
      },
      // RFC 9116: where to report a vulnerability. Rendered per request: it carries a date.
      "/.well-known/security.txt": {
        GET: secure((request: Request) =>
          this.textFile({
            request,
            body: renderSecurityTxt({ siteUrl: this.options.siteUrl, now: new Date() }),
            type: "text/plain; charset=utf-8",
          }),
        ),
      },
      // Global Privacy Control: this site honours the signal (nothing is counted).
      "/.well-known/gpc.json": {
        GET: secure((request: Request) =>
          this.textFile({ request, body: this.gpc, type: "application/json" }),
        ),
      },
      "/robots.txt": {
        GET: secure((request: Request) =>
          this.textFile({ request, body: this.robots, type: "text/plain; charset=utf-8" }),
        ),
      },
      "/favicon.ico": {
        GET: secure((request: Request) => this.icon({ request, icon: ICONS.favicon })),
      },
      "/apple-touch-icon.png": {
        GET: secure((request: Request) => this.icon({ request, icon: ICONS.apple })),
      },
      "/assets/:hash/:file": {
        GET: secure((request: Bun.BunRequest<"/assets/:hash/:file">) => this.asset(request)),
      },
      "/count/:language/:action/:item": secure(
        (request: Bun.BunRequest<"/count/:language/:action/:item">) =>
          request.method === "POST" ? this.count(request) : methodNotAllowed(),
      ),
    };
  }

  /**
   * Fallback for paths no route matches (`Bun.serve({ fetch })`). Scanners
   * asking for addresses that don't exist land here, so it is counted apart.
   */
  readonly fallback = (request: Request): Response => {
    const language = languageOfPath(new URL(request.url).pathname);
    this.options.sent.record({ request, type: "not-found", body: NOT_FOUND_HTML[language] });
    return withHsts(notFound(language));
  };

  /** A page, rendered once at startup. */
  private page({ request, path }: PageProps): Response {
    const page = this.pages.get(path);
    if (!page) {
      return this.fallback(request);
    }
    this.options.sent.record({ request, type: "page", language: page.language, body: page.html });
    return htmlResponse({ status: 200, html: page.html, edgeCache: true });
  }

  /**
   * A small text file: the sitemap, robots.txt, llms.txt or a `/.well-known/`
   * file. They change only with the site's address or a deploy, so browsers and
   * Cloudflare may keep them for an hour.
   */
  private textFile({ request, body, type }: TextFileProps): Response {
    this.options.sent.record({ request, type: "other", body });
    return new Response(body, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  /** An icon, counted as an image. */
  private icon({ request, icon }: IconProps): Response {
    this.options.sent.record({ request, type: "image", body: icon.body });
    return iconResponse(icon);
  }

  /**
   * A stylesheet, script, font or icon. Its address changes with its content,
   * so browsers may keep it for good. During a rollout the old and the new
   * container both answer: one asked for the other's version sends its own, but
   * tells the browser not to keep it under that address.
   */
  private asset(request: Bun.BunRequest<"/assets/:hash/:file">): Response {
    const asset = ASSETS.get(request.params.file);
    if (!asset) {
      return this.fallback(request);
    }
    this.options.sent.record({ request, type: sentTypeOf(asset.type), body: asset.body });
    const current = asset.hash === request.params.hash;
    // The MCP server's view, in a sandboxed frame inside a chat app, loads the fonts too.
    const font = asset.type === "font/woff2";
    return new Response(asset.body, {
      headers: {
        "Content-Type": asset.type,
        "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-store",
        "Cross-Origin-Resource-Policy": font ? "cross-origin" : "same-origin",
        ...(font ? { "Access-Control-Allow-Origin": "*" } : {}),
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  /** `POST /count/<language>/<action>/<item>`: add one to that total, unless asked not to. */
  private count(request: Bun.BunRequest<"/count/:language/:action/:item">): Response {
    const site = request.headers.get("sec-fetch-site");
    if (site !== null && site !== "same-origin") {
      return emptyResponse(403);
    }
    if (asksForPrivacy(request)) {
      return emptyResponse(204);
    }
    return emptyResponse(this.options.interactions.record(request.params) ? 204 : 404);
  }
}
