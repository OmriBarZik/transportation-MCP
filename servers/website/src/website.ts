import { ASSETS, ICONS } from "./assets.ts";
import { renderNotFound, renderPage } from "./page.ts";
import type { Language } from "./interactions.types.ts";
import type { HtmlResponseProps, Icon, WebsiteProps } from "./website.types.ts";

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

/** A whole page. */
function htmlResponse({ status, html }: HtmlResponseProps): Response {
  return new Response(html, { status, headers: PAGE_HEADERS });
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

/** Fallback for paths no route matches (`Bun.serve({ fetch })`). */
export function notFound(): Response {
  return htmlResponse({ status: 404, html: renderNotFound() });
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
  private readonly pages: Record<Language, string>;

  constructor(options: WebsiteProps) {
    this.options = options;
    this.pages = {
      he: renderPage({ language: "he", mcpUrl: options.mcpUrl }),
      en: renderPage({ language: "en", mcpUrl: options.mcpUrl }),
    };
  }

  /** Routes for `Bun.serve({ routes })`. */
  routes() {
    return {
      "/": { GET: () => this.page("he") },
      "/en": { GET: () => this.page("en") },
      "/health": {
        GET: () => Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }),
      },
      "/favicon.ico": { GET: () => iconResponse(ICONS.favicon) },
      "/apple-touch-icon.png": { GET: () => iconResponse(ICONS.apple) },
      "/assets/:hash/:file": {
        GET: (request: Bun.BunRequest<"/assets/:hash/:file">) => this.asset(request),
      },
      "/count/:language/:action/:item": (
        request: Bun.BunRequest<"/count/:language/:action/:item">,
      ) => (request.method === "POST" ? this.count(request) : methodNotAllowed()),
    };
  }

  /** The page in a language, rendered once at startup. */
  private page(language: Language): Response {
    return htmlResponse({ status: 200, html: this.pages[language] });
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
      return notFound();
    }
    const current = asset.hash === request.params.hash;
    return new Response(asset.body, {
      headers: {
        "Content-Type": asset.type,
        "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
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
