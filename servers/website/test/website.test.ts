import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { ASSETS } from "../src/assets.ts";
import { readConfig } from "../src/config.ts";
import { APPS, INTERACTION_SERIES, Interactions } from "../src/interactions.ts";
import { copyText } from "../src/page.ts";
import { SENT_SERIES, SENT_TYPES, SentBytes, sentTypeOf } from "../src/sent-bytes.ts";
import { LLMS_TOOLS } from "../src/llms.ts";
import { renderSitemap } from "../src/sitemap.ts";
import { renderSecurityTxt } from "../src/well-known.ts";
import { TOOLS } from "../../mcp-server/src/tools/index.ts";
import { Website, languageOfPath } from "../src/website.ts";
import { CONTENT } from "../src/content.ts";
import { createInternalGuard } from "@transit/internal";
import { createLogger } from "@transit/logger";
import { createMetrics } from "@transit/metrics";
import type { AddAmountProps, Attributes } from "@transit/metrics";
import type { Server } from "bun";
import type { ContrastProps, CountProps, SentEntry } from "./website.test.types.ts";

const MCP_URL = "https://transit.example.org/mcp";
const PAGES = ["/", "/en"];

let counted: Attributes[] = [];
let sentCounted: SentEntry[] = [];
let guardLines: string[] = [];
let server: Server<undefined>;
let origin: string;

/** The counter the website would send to Grafana, kept in memory. */
const counter = {
  add: (attributes: Attributes = {}): void => {
    counted.push(attributes);
  },
  addAmount: (): void => {
    throw new Error("interactions are counted one at a time");
  },
};

/** Keep a line the internal guard logged. */
function keepGuardLine(line: string): void {
  guardLines.push(line);
}

/** The counter of bytes sent, kept in memory. */
const sentCounter = {
  add: (): void => {
    throw new Error("bytes are counted as amounts");
  },
  addAmount: ({ attributes = {}, amount }: AddAmountProps): void => {
    sentCounted.push({ attributes, amount });
  },
};

beforeAll(() => {
  const website = new Website({
    mcpUrl: MCP_URL,
    siteUrl: "https://transit.example.org",
    interactions: new Interactions({ counter }),
    sent: new SentBytes({ counter: sentCounter }),
    guard: createInternalGuard({
      metrics: createMetrics({ service: "test", version: "0" }),
      logger: createLogger({
        scope: "test",
        sink: {
          debug: keepGuardLine,
          info: keepGuardLine,
          warn: keepGuardLine,
          error: keepGuardLine,
        },
      }),
    }),
  });
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: website.routes(),
    fetch: website.fallback,
  });
  origin = server.url.origin;
});

beforeEach(() => {
  counted = [];
  sentCounted = [];
  guardLines = [];
});

afterAll(async () => {
  await server.stop(true);
});

/** A text file the pages load. */
function assetText(name: string): string {
  const body = ASSETS.get(name)?.body;
  return typeof body === "string" ? body : "";
}

/** The HTML of a page. */
async function html(path: string): Promise<string> {
  const response = await fetch(`${origin}${path}`);
  return await response.text();
}

/** Every value of an attribute in this HTML. */
function attributeValues(name: string) {
  return (page: string): string[] =>
    [...page.matchAll(new RegExp(` ${name}="([^"]*)"`, "g"))].map((match) => match[1] ?? "");
}

/** Report an interaction the way the page's script does. */
async function count({ path, headers = {} }: CountProps): Promise<number> {
  const response = await fetch(`${origin}/count/${path}`, { method: "POST", headers });
  return response.status;
}

/** A colour's relative luminance (WCAG 2.2). */
function luminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The contrast ratio of two colours (WCAG 2.2). */
function contrast({ text, background }: ContrastProps): number {
  const [darker = 0, lighter = 0] = [luminance(text), luminance(background)].toSorted(
    (left, right) => left - right,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

/** The colours a block of CSS defines, by name. */
function colours(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/g)].map((match) => [match[1], match[2]]),
  );
}

/** The stylesheet's colours, for light and dark. */
function themes(): Record<string, string>[] {
  const css = assetText("site.css");
  const [, light = "", dark = ""] = css.split(":root {");
  return [colours(light), { ...colours(light), ...colours(dark) }];
}

test("website sets no cookie on any address", async () => {
  for (const path of [...PAGES, "/missing", "/internal/health", "/assets/x/site.css"]) {
    const response = await fetch(`${origin}${path}`);
    expect(response.headers.get("set-cookie")).toBeNull();
    await response.text();
  }
  const response = await fetch(`${origin}/count/he/view/page`, { method: "POST" });
  expect(response.headers.get("set-cookie")).toBeNull();
});

test("website script uses no cookies and no storage", () => {
  const script = assetText("site.js");
  expect(script).toContain("sendBeacon");
  expect(script).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB/);
});

test("website pages load nothing from anywhere else", async () => {
  for (const path of PAGES) {
    const page = await html(path);
    expect(attributeValues("src")(page).filter((url) => !url.startsWith("/assets/"))).toEqual([]);
    expect(page).not.toMatch(/<(iframe|img|embed|object)\b/);
    expect(page).not.toMatch(/<link[^>]+href="https?:/);
    expect(page).not.toMatch(/ style="|<style|<script>/);
  }
  expect(assetText("site.css")).not.toMatch(/https?:/);
});

test("website policy allows only its own files and sends no referrer", async () => {
  const response = await fetch(origin);
  const policy = response.headers.get("content-security-policy") ?? "";
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("script-src 'self'");
  expect(policy).toContain("require-trusted-types-for 'script'");
  expect(policy).not.toMatch(/unsafe|https?:|\*/);
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
});

test("website pages preload only fonts the stylesheet uses, at the same address", async () => {
  const css = assetText("site.css");
  for (const path of PAGES) {
    const page = await html(path);
    const preloads = [
      ...page.matchAll(/<link rel="preload" href="([^"]+)" as="font"[^>]*crossorigin>/g),
    ];
    expect(preloads).toHaveLength(2);
    for (const [, url = ""] of preloads) {
      expect(css).toContain(`url("${url}")`);
    }
  }
});

test("website counts an interaction as three fixed words and nothing else", async () => {
  const headers = { "User-Agent": "Someone/1.0", "X-Forwarded-For": "203.0.113.7" };
  expect(await count({ path: "he/copy/claude", headers })).toBe(204);
  expect(counted).toEqual([{ language: "he", action: "copy", item: "claude" }]);
});

test("website counts nothing outside the fixed set", async () => {
  expect(await count({ path: "he/copy/somebody@example.org" })).toBe(404);
  expect(await count({ path: "fr/view/page" })).toBe(404);
  expect(await count({ path: "he/toString/constructor" })).toBe(404);
  expect(counted).toEqual([]);
  expect(INTERACTION_SERIES).toHaveLength(48);
});

test("website counts nothing when the browser asks for privacy", async () => {
  expect(await count({ path: "he/view/page", headers: { "Sec-GPC": "1" } })).toBe(204);
  expect(await count({ path: "he/view/page", headers: { DNT: "1" } })).toBe(204);
  expect(counted).toEqual([]);
});

test("website refuses counts sent by other sites, and by GET", async () => {
  const headers = { "Sec-Fetch-Site": "cross-site" };
  expect(await count({ path: "he/view/page", headers })).toBe(403);
  const response = await fetch(`${origin}/count/he/view/page`);
  expect(response.status).toBe(405);
  expect(counted).toEqual([]);
});

test("Interactions stops counting past the limit, until the next minute", () => {
  let time = 1_000_000;
  const interactions = new Interactions({ counter, perMinute: 2, now: () => time });
  const view = { language: "en", action: "view", item: "page" };
  for (let sent = 0; sent < 5; sent++) {
    expect(interactions.record(view)).toBe(true);
  }
  expect(counted).toHaveLength(2);
  time += 60_000;
  interactions.record(view);
  expect(counted).toHaveLength(3);
});

test("website counts everything its page can report", async () => {
  const known = new Set(INTERACTION_SERIES.map((series) => `${series.action}/${series.item}`));
  for (const path of PAGES) {
    const page = await html(path);
    const reported = [
      ...attributeValues("data-count")(page),
      ...attributeValues("data-copy")(page).map((app) => `copy/${app}`),
      "view/page",
    ];
    expect(reported.filter((name) => !known.has(name))).toEqual([]);
  }
});

test("website pages say their language and direction, and link to each other", async () => {
  expect(await html("/")).toContain('<html lang="he" dir="rtl">');
  expect(await html("/en")).toContain('<html lang="en" dir="ltr">');
  expect(await html("/")).toContain('href="/en" lang="en" hreflang="en">English</a>');
  expect(await html("/en")).toContain('href="/" lang="he" hreflang="he">עברית</a>');
});

test("website pages have the same parts in both languages", async () => {
  const [hebrew = "", english = ""] = await Promise.all(PAGES.map(html));
  expect(attributeValues("id")(hebrew)).toEqual(attributeValues("id")(english));
  expect(attributeValues("data-count")(hebrew)).toEqual(attributeValues("data-count")(english));
});

test("website headings never skip a level, under one h1", async () => {
  for (const path of [...PAGES, "/missing"]) {
    const page = await html(path);
    const levels = [...page.matchAll(/<h([1-6])/g)].map((match) => Number(match[1]));
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    levels.reduce((previous, level) => {
      expect(level - previous).toBeLessThanOrEqual(1);
      return level;
    });
  }
});

test("website ids are unique, and every reference to one resolves", async () => {
  for (const path of PAGES) {
    const page = await html(path);
    const ids = attributeValues("id")(page);
    expect(new Set(ids).size).toBe(ids.length);
    const references = [
      ...attributeValues("aria-labelledby")(page),
      ...attributeValues("href")(page).flatMap((url) =>
        url.startsWith("#") ? [url.slice(1)] : [],
      ),
    ];
    expect(references.filter((id) => !ids.includes(id))).toEqual([]);
  }
});

test("website text has at least 4.5:1 contrast in light and dark", () => {
  for (const theme of themes()) {
    for (const name of ["text", "muted", "time-live", "time-aging", "time-old"]) {
      const ratio = contrast({ text: theme[name] ?? "", background: theme.page ?? "" });
      expect(ratio, `${name} on ${theme.page}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const stock of ["stock-bus", "stock-rail", "stock-light-rail"]) {
      const ratio = contrast({ text: theme.ink ?? "", background: theme[stock] ?? "" });
      expect(ratio, `ink on ${stock}`).toBeGreaterThanOrEqual(7);
    }
  }
});

test("website shows the configured address in every app's steps", async () => {
  const page = await html("/");
  expect(page.split(MCP_URL)).toHaveLength(APPS.length + 1);
  expect(copyText({ app: "claude-code", mcpUrl: MCP_URL })).toBe(
    `claude mcp add --scope user --transport http israel-transit ${MCP_URL}`,
  );
  for (const app of ["grok-bot", "muse"] as const) {
    expect(copyText({ app, mcpUrl: MCP_URL })).toContain(` ${MCP_URL}`);
  }
  expect(JSON.parse(copyText({ app: "grok-build", mcpUrl: MCP_URL }))).toEqual({
    mcpServers: { "israel-transit": { url: MCP_URL } },
  });
});

test("website files are kept for good only under their own address", async () => {
  const page = await html("/");
  const stylesheet = /href="(\/assets\/[^"]+\.css)"/.exec(page)?.[1] ?? "";
  const current = await fetch(`${origin}${stylesheet}`);
  expect(current.headers.get("cache-control")).toContain("immutable");
  const css = await current.text();
  const older = await fetch(`${origin}/assets/older/site.css`);
  expect(older.headers.get("cache-control")).toBe("no-store");
  await older.text();
  const fonts = [...css.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1] ?? "");
  expect(fonts).toHaveLength(6);
  for (const url of fonts) {
    const font = await fetch(`${origin}${url}`);
    expect(font.status).toBe(200);
    expect(font.headers.get("content-type")).toBe("font/woff2");
    expect(font.headers.get("cache-control")).toContain("immutable");
    await font.bytes();
  }
});

test("website serves its icons at the addresses browsers ask for", async () => {
  const page = await html("/");
  for (const [path, type] of [
    ["/favicon.ico", "image/x-icon"],
    ["/apple-touch-icon.png", "image/png"],
  ] as const) {
    expect(page).toContain(`href="${path}"`);
    const icon = await fetch(`${origin}${path}`);
    expect(icon.status).toBe(200);
    expect(icon.headers.get("content-type")).toBe(type);
    expect((await icon.bytes()).length).toBeGreaterThan(100);
  }
});

test("website answers 404 with a page for an unknown address", async () => {
  const response = await fetch(`${origin}/nothing/here`);
  expect(response.status).toBe(404);
  const page = await response.text();
  expect(page).toContain("<title>הדף לא נמצא</title>");
  expect(page).toContain('<html lang="he" dir="rtl">');
  expect(page).toContain('class="go" href="/"');
  // The home page's header: its sections, and the other language.
  expect(page).toContain('<header class="top">');
  expect(page).toContain('<li><a href="/#add">');
  expect(page).toContain('class="other" href="/en"');
  // One language only: none of the English words.
  expect(page).not.toContain(CONTENT.en.notFound.text);
  // Line 404 is in the timetable, and no real bus ever came.
  expect(page).toContain('class="printed ');
  expect(page).not.toContain('class="hole ');
  const drawing = /src="(\/assets\/[^"]+\.svg)"/.exec(page)?.[1] ?? "";
  expect((await fetch(`${origin}${drawing}`)).headers.get("content-type")).toBe("image/svg+xml");
});

test("website answers 404 in English under /en, with the English header", async () => {
  const response = await fetch(`${origin}/en/nothing`);
  expect(response.status).toBe(404);
  const page = await response.text();
  expect(page).toContain('<html lang="en" dir="ltr">');
  expect(page).toContain(`<title>${CONTENT.en.notFound.title}</title>`);
  expect(page).toContain('class="go" href="/en"');
  expect(page).toContain('<li><a href="/en#add">');
  expect(page).toContain('class="other" href="/"');
  expect(page).not.toContain(CONTENT.he.notFound.text);
});

test("languageOfPath picks English only under /en", () => {
  expect(languageOfPath("/en")).toBe("en");
  expect(languageOfPath("/en/stops/1")).toBe("en");
  expect(languageOfPath("/EN/x")).toBe("en");
  expect(languageOfPath("/english")).toBe("he");
  expect(languageOfPath("/nothing")).toBe("he");
});

test("readConfig works with nothing set, and refuses an address that isn't one", () => {
  expect(readConfig({})).toMatchObject({ port: 3002, mcpUrl: "http://127.0.0.1:3000/mcp" });
  expect(readConfig({ PUBLIC_MCP_URL: "" }).mcpUrl).toBe("http://127.0.0.1:3000/mcp");
  expect(() => readConfig({ PUBLIC_MCP_URL: "javascript:alert(1)" })).toThrow("PUBLIC_MCP_URL");
  // It becomes part of a command people paste into a terminal.
  expect(() => readConfig({ PUBLIC_MCP_URL: "https://a.example/mcp;id" })).toThrow();
  expect(() => readConfig({ PUBLIC_MCP_URL: "https://a.example/$(id)" })).toThrow();
});

/** Fetch a path and return the size of the body that arrived. */
async function bodySize(path: string): Promise<number> {
  const response = await fetch(`${origin}${path}`);
  return (await response.arrayBuffer()).byteLength;
}

test("website counts the bytes it sends by kind of file, and pages by language", async () => {
  const css = ASSETS.get("site.css");
  const font = ASSETS.get("miriam-hebrew-400.woff2");
  const script = ASSETS.get("site.js");
  const sizes = {
    he: await bodySize("/"),
    en: await bodySize("/en"),
    css: await bodySize(`/assets/${css?.hash}/site.css`),
    font: await bodySize(`/assets/${font?.hash}/miriam-hebrew-400.woff2`),
    js: await bodySize(`/assets/${script?.hash}/site.js`),
    icon: await bodySize("/favicon.ico"),
    svg: await bodySize(`/assets/x/icon.svg`),
    missing: await bodySize("/wp-login.php"),
  };
  expect(sentCounted).toEqual([
    { attributes: { type: "page", language: "he" }, amount: sizes.he },
    { attributes: { type: "page", language: "en" }, amount: sizes.en },
    { attributes: { type: "css", language: "none" }, amount: sizes.css },
    { attributes: { type: "font", language: "none" }, amount: sizes.font },
    { attributes: { type: "js", language: "none" }, amount: sizes.js },
    { attributes: { type: "image", language: "none" }, amount: sizes.icon },
    { attributes: { type: "image", language: "none" }, amount: sizes.svg },
    { attributes: { type: "not-found", language: "none" }, amount: sizes.missing },
  ]);
  expect(Object.values(sizes).every((size) => size > 0)).toBe(true);
});

test("website counts no bytes for health checks, counts or HEAD requests", async () => {
  await bodySize("/internal/health");
  await count({ path: "he/view/page" });
  await fetch(`${origin}/`, { method: "HEAD" });
  expect(sentCounted).toEqual([]);
});

test("website only ever counts bytes under its fixed series", async () => {
  for (const path of [...PAGES, "/apple-touch-icon.png", "/nope", "/assets/x/unknown.css"]) {
    await bodySize(path);
  }
  const allowed = new Set(SENT_SERIES.map((series) => JSON.stringify(series)));
  for (const entry of sentCounted) {
    expect(allowed.has(JSON.stringify(entry.attributes))).toBe(true);
  }
  expect(SENT_SERIES).toHaveLength(SENT_TYPES.length + 1);
});

test("sentTypeOf names every kind of file the website serves", () => {
  expect(sentTypeOf("text/html; charset=utf-8")).toBe("page");
  expect(sentTypeOf("text/css; charset=utf-8")).toBe("css");
  expect(sentTypeOf("text/javascript; charset=utf-8")).toBe("js");
  expect(sentTypeOf("font/woff2")).toBe("font");
  expect(sentTypeOf("image/svg+xml")).toBe("image");
  expect(sentTypeOf("image/x-icon")).toBe("image");
  expect(sentTypeOf("application/json")).toBe("other");
  for (const asset of ASSETS.values()) {
    expect(sentTypeOf(asset.type)).not.toBe("other");
  }
});

test("website says live times come through curlbus for now, and direct SIRI is in the works", async () => {
  const hebrew = await html("/");
  expect(hebrew).toContain("כרגע דרך curlbus");
  expect(hebrew).toContain("בעבודה");
  const english = await html("/en");
  expect(english).toContain("For now through curlbus");
  expect(english).toContain("working on it");
  expect(english).not.toContain("The operators’ GPS, through");
});

test("website lets Cloudflare keep the pages for 6 hours, but browsers check every time", async () => {
  for (const path of PAGES) {
    const response = await fetch(`${origin}${path}`);
    await response.text();
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBe("max-age=21600");
  }
});

test("website never lets Cloudflare keep a 404, a count or the health check", async () => {
  const missing = await fetch(`${origin}/wp-login.php`);
  await missing.text();
  expect(missing.headers.get("cloudflare-cdn-cache-control")).toBe("no-store");
  const health = await fetch(`${origin}/internal/health`);
  await health.text();
  expect(health.headers.get("cache-control")).toBe("no-store");
  const countReply = await fetch(`${origin}/count/he/view/page`, { method: "POST" });
  expect(countReply.headers.get("cache-control")).toBe("no-store");
});

test("website serves a sitemap of both pages, each naming the other as its translation", async () => {
  const response = await fetch(`${origin}/sitemap.xml`);
  expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");
  expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
  const xml = await response.text();
  expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])).toEqual([
    "https://transit.example.org/",
    "https://transit.example.org/en",
  ]);
  for (const hreflang of ["he", "en", "x-default"]) {
    expect(xml.match(new RegExp(`hreflang="${hreflang}"`, "g"))).toHaveLength(2);
  }
  expect(xml).toContain('hreflang="en" href="https://transit.example.org/en"');
});

test("website robots.txt keeps crawlers out of internal paths and the counter, and names the sitemap", async () => {
  const response = await fetch(`${origin}/robots.txt`);
  expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  const text = await response.text();
  expect(text).toContain("Disallow: /internal/");
  expect(text).toContain("Disallow: /count/");
  expect(text).toContain("Sitemap: https://transit.example.org/sitemap.xml");
  expect(text).not.toMatch(/Disallow: \/\s*$/m);
});

test("renderSitemap escapes the address, and readConfig takes the site from the MCP address by default", () => {
  expect(renderSitemap("https://a.example")).toContain("<loc>https://a.example/</loc>");
  expect(readConfig({ PUBLIC_MCP_URL: "https://transit.example.org/mcp" }).siteUrl).toBe(
    "https://transit.example.org",
  );
  expect(
    readConfig({
      PUBLIC_MCP_URL: "https://transit.example.org/mcp",
      PUBLIC_SITE_URL: "https://www.example.org",
    }).siteUrl,
  ).toBe("https://www.example.org");
  expect(() => readConfig({ PUBLIC_SITE_URL: "https://www.example.org/path" })).toThrow(
    "PUBLIC_SITE_URL",
  );
});

test("website answers its health check from inside, and a plain 404 from the internet", async () => {
  const inside = await fetch(`${origin}/internal/health`);
  expect(await inside.json()).toEqual({ ok: true });
  for (const header of ["cf-ray", "cf-connecting-ip", "cdn-loop"]) {
    const outside = await fetch(`${origin}/internal/health`, { headers: { [header]: "x" } });
    expect(outside.status).toBe(404);
    expect(await outside.text()).toBe(await (await fetch(`${origin}/no-such-page`)).text());
  }
  const unknown = await fetch(`${origin}/internal/metrics`, {
    headers: { "cf-ray": "8f1e2d3c4b5a6978-TLV", "cf-connecting-ip": "203.0.113.9" },
  });
  expect(unknown.status).toBe(404);
  await unknown.text();
  const old = await fetch(`${origin}/health`);
  expect(old.status).toBe(404);
  await old.text();
  expect(guardLines).toHaveLength(4);
  expect(guardLines.at(-1)).toContain("/internal/metrics");
  expect(guardLines.at(-1)).toContain("8f1e2d3c4b5a6978-TLV");
  expect(guardLines.join("\n")).not.toContain("203.0.113.9");
});

test("website llms.txt describes the server for agents, from the configured addresses", async () => {
  const response = await fetch(`${origin}/llms.txt`);
  expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
  const text = await response.text();
  expect(text.split("\n")[0]).toBe("# Israel Transit MCP");
  expect(text).toMatch(/^> .+/m);
  expect(text).toContain(`MCP address (Streamable HTTP, no authentication): ${MCP_URL}`);
  expect(text).toContain("](https://transit.example.org/)");
  expect(text).toContain("](https://transit.example.org/en)");
  for (const heading of ["## Connect", "## Tools", "## Data sources", "## Pages", "## Optional"]) {
    expect(text).toContain(`\n${heading}\n`);
  }
});

test("llms.txt lists exactly the MCP server's tools", () => {
  expect(LLMS_TOOLS.map(([name]) => name)).toEqual(TOOLS.map((tool) => tool.listing.name));
});

test("website security.txt follows RFC 9116, with no personal address", async () => {
  const response = await fetch(`${origin}/.well-known/security.txt`);
  expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  const text = await response.text();
  expect(text).toContain(
    "Contact: https://github.com/OmriBarZik/transportation-MCP/security/advisories/new",
  );
  expect(text).toContain("Preferred-Languages: he, en");
  expect(text).toContain("Canonical: https://transit.example.org/.well-known/security.txt");
  expect(text).not.toMatch(/mailto:|@/);
  const expires = Date.parse(/^Expires: (.+)$/m.exec(text)?.[1] ?? "");
  expect(expires - Date.now()).toBeGreaterThan(300 * 86_400_000);
  expect(expires - Date.now()).toBeLessThan(365 * 86_400_000);
});

test("renderSecurityTxt counts the expiry from the day it is asked", () => {
  const text = renderSecurityTxt({
    siteUrl: "https://a.example",
    now: new Date("2027-03-01T15:30:00Z"),
  });
  expect(text).toContain("Expires: 2028-02-24T00:00:00Z");
});

test("website gpc.json says it honours Global Privacy Control", async () => {
  const response = await fetch(`${origin}/.well-known/gpc.json`);
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(await response.json()).toMatchObject({ gpc: true });
});

test("website sends HSTS for a year on every answer, without subdomains or preload", async () => {
  const paths = [...PAGES, "/missing", "/internal/health", "/assets/x/site.css", "/robots.txt"];
  for (const path of paths) {
    const response = await fetch(`${origin}${path}`);
    expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
    await response.text();
  }
  const countAnswer = await fetch(`${origin}/count/he/view/page`, { method: "POST" });
  expect(countAnswer.headers.get("strict-transport-security")).toBe("max-age=31536000");
});
