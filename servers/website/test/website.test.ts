import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { ASSETS, assetUrl } from "../src/assets.ts";
import { readConfig } from "../src/config.ts";
import { APPS, INTERACTION_SERIES, Interactions } from "../src/interactions.ts";
import { MCP_URL_MARK } from "../src/addresses.ts";
import { pageHtml } from "../src/built-pages.ts";
import { copyText } from "../src/copy-text.ts";
import { stepParts } from "../src/guide.ts";
import { SENT_SERIES, SENT_TYPES, SentBytes, sentTypeOf } from "../src/sent-bytes.ts";
import { LLMS_TOOLS } from "../src/llms.ts";
import { renderSitemap } from "../src/sitemap.ts";
import { renderSecurityTxt } from "../src/well-known.ts";
import { TOOLS } from "../../mcp-server/src/tools/index.ts";
import { Website, languageOfPath } from "../src/website.ts";
import { CONTENT } from "../src/content.ts";
import { A11Y_PATHS, PAGES, PAGE_KINDS } from "../src/pages.ts";
import { TOKENS_CSS } from "@transit/brand";
import { createInternalGuard } from "@transit/internal";
import { createLogger } from "@transit/logger";
import { createMetrics } from "@transit/metrics";
import type { AddAmountProps, Attributes } from "@transit/metrics";
import type { Server } from "bun";
import type {
  ContrastProps,
  CountProps,
  ElementsProps,
  FoundElement,
  SentEntry,
} from "./website.test.types.ts";

const MCP_URL = "https://transit.example.org/mcp";
/** Every page's address, from the list the routes come from. */
const PAGE_PATHS = PAGES.map((page) => page.path);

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

/** The page's header, from `<header` to `</header>`. */
function pageHeader(page: string): string {
  return /<header[\s\S]*?<\/header>/.exec(page)?.[0] ?? "";
}

/** The page's footer, from `<footer` to `</footer>`. */
function pageFooter(page: string): string {
  return /<footer[\s\S]*?<\/footer>/.exec(page)?.[0] ?? "";
}

/** Every element a selector finds in this HTML: its attributes and its text, whatever order the attributes are in. */
function elements({ page, selector }: ElementsProps): FoundElement[] {
  const found: FoundElement[] = [];
  new HTMLRewriter()
    .on(selector, {
      element: (element) => {
        found.push({ attributes: Object.fromEntries(element.attributes), text: "" });
      },
      text: (chunk) => {
        const last = found.at(-1);
        if (last) {
          last.text += chunk.text;
        }
      },
    })
    .transform(page);
  return found;
}

/** The addresses that the links a selector finds lead to. */
function linksTo({ page, selector }: ElementsProps): (string | undefined)[] {
  return elements({ page, selector }).map(({ attributes }) => attributes["href"]);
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

/** The colours by name, for light and dark, from the tokens the stylesheet starts with: a plain one is the same in both. */
function themes(): Record<string, string>[] {
  const colours = [
    ...TOKENS_CSS.matchAll(/--([a-z-]+): (?:light-dark\()?(#[\da-f]{6})(?:, (#[\da-f]{6})\))?;/g),
  ];
  return [
    Object.fromEntries(colours.map(([, name = "", light = ""]) => [name, light])),
    Object.fromEntries(colours.map(([, name = "", light = "", dark = light]) => [name, dark])),
  ];
}

test.each([...A11Y_PATHS, "/internal/health", "/assets/x/site.css"])(
  "website sets no cookie on %s",
  async (path) => {
    const response = await fetch(`${origin}${path}`);
    expect(response.headers.get("set-cookie")).toBeNull();
    await response.text();
  },
);

test("website sets no cookie when it counts", async () => {
  const response = await fetch(`${origin}/count/he/view/page`, { method: "POST" });
  expect(response.headers.get("set-cookie")).toBeNull();
});

test("website script uses no cookies and no storage", () => {
  const script = assetText("site.js");
  expect(script).toContain("sendBeacon");
  expect(script).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB/);
});

test.each(PAGE_PATHS)("website page %s loads nothing from anywhere else", async (path) => {
  const page = await html(path);
  expect(attributeValues("src")(page).filter((url) => !url.startsWith("/assets/"))).toEqual([]);
  expect(page).not.toMatch(/<(iframe|img|embed|object)\b/);
  expect(page).not.toMatch(/<link[^>]+href="https?:/);
  expect(page).not.toMatch(/ style="|<style|<script>/);
});

test.each(A11Y_PATHS)(
  "website page %s asks for every file at its current address, and has the MCP address filled in",
  async (path) => {
    const page = await html(path);
    const files = [...attributeValues("href")(page), ...attributeValues("src")(page)].filter(
      (url) => url.startsWith("/assets/"),
    );
    // The stylesheet, the icon and two fonts at least.
    expect(files.length).toBeGreaterThan(3);
    const answers = await Promise.all(files.map(async (url) => await fetch(`${origin}${url}`)));
    await Promise.all(answers.map(async (answer) => await answer.arrayBuffer()));
    expect(
      answers.filter((answer) => !answer.headers.get("cache-control")?.includes("immutable")),
    ).toEqual([]);
    expect(page).not.toContain(MCP_URL_MARK);
  },
);

test("pageHtml refuses an address with no built page, and makes the MCP address safe in HTML", () => {
  expect(() => pageHtml({ path: "/nothing", mcpUrl: MCP_URL })).toThrow("/nothing");
  expect(pageHtml({ path: "/", mcpUrl: "https://a.example/?a=<b>&c" })).toContain(
    "https://a.example/?a=&lt;b&gt;&amp;c",
  );
});

test("stepParts turns {…} into the step's link, and keeps the names of buttons apart", () => {
  const link = { href: "https://muse.ai", name: "muse" } as const;
  expect(stepParts({ text: "Open {Muse} first", link })).toEqual([
    { text: "Open " },
    { text: "Muse", href: "https://muse.ai", count: "link/muse" },
    { text: " first" },
  ]);
  expect(stepParts({ text: "Press Add, then Add custom connector" })).toEqual([
    { text: "Press Add, then ", isName: false },
    { text: "Add custom connector", isName: true },
  ]);
});

test.each(A11Y_PATHS)("website page %s gives no element the same attribute twice", async (path) => {
  const twice = [...(await html(path)).matchAll(/<[a-z][^>]*>/g)].filter(([tag]) => {
    const names = [...tag.replaceAll(/"[^"]*"/g, "").matchAll(/ ([a-z-]+)/g)].map(
      (match) => match[1],
    );
    return new Set(names).size !== names.length;
  });
  expect(twice.map(([tag]) => tag)).toEqual([]);
});

test("website stylesheet loads nothing from anywhere else", () => {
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

test.each(PAGE_PATHS)(
  "website page %s preloads only fonts the stylesheet uses, at the same address",
  async (path) => {
    const css = assetText("site.css");
    const page = await html(path);
    const preloads = [
      ...page.matchAll(/<link rel="preload" href="([^"]+)" as="font"[^>]*crossorigin>/g),
    ].map(([, url = ""]) => url);
    expect(preloads).toHaveLength(2);
    expect(preloads.filter((url) => !css.includes(`url("${url}")`))).toEqual([]);
  },
);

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
  expect(Array.from({ length: 5 }, () => interactions.record(view))).toEqual([
    true,
    true,
    true,
    true,
    true,
  ]);
  expect(counted).toHaveLength(2);
  time += 60_000;
  interactions.record(view);
  expect(counted).toHaveLength(3);
});

test.each(PAGE_PATHS)("website counts everything page %s can report", async (path) => {
  const known = new Set(INTERACTION_SERIES.map((series) => `${series.action}/${series.item}`));
  const page = await html(path);
  const reported = [
    ...attributeValues("data-count")(page),
    ...attributeValues("data-copy")(page).map((app) => `copy/${app}`),
    "view/page",
  ];
  expect(reported.filter((name) => !known.has(name))).toEqual([]);
});

test("website pages say their language and direction, and link to each other", async () => {
  expect(await html("/")).toContain('<html lang="he" dir="rtl">');
  expect(await html("/en")).toContain('<html lang="en" dir="ltr">');
  expect(elements({ page: await html("/"), selector: "header .other" })).toMatchObject([
    { attributes: { href: "/en", lang: "en", hreflang: "en" }, text: "English" },
  ]);
  expect(elements({ page: await html("/en"), selector: "header .other" })).toMatchObject([
    { attributes: { href: "/", lang: "he", hreflang: "he" }, text: "עברית" },
  ]);
});

test.each(PAGE_KINDS)("website %s page has the same parts in both languages", async (kind) => {
  const versions = PAGES.filter((page) => page.kind === kind).map((page) => page.path);
  const [hebrew = "", english = ""] = await Promise.all(versions.map(html));
  expect(attributeValues("id")(hebrew)).toEqual(attributeValues("id")(english));
  expect(attributeValues("data-count")(hebrew)).toEqual(attributeValues("data-count")(english));
  expect([...hebrew.matchAll(/<h[1-6]/g)].length).toBe([...english.matchAll(/<h[1-6]/g)].length);
});

test.each(A11Y_PATHS)("website headings on %s never skip a level, under one h1", async (path) => {
  const page = await html(path);
  const levels = [...page.matchAll(/<h([1-6])/g)].map((match) => Number(match[1]));
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  const skips = levels.filter((level, index) => index > 0 && level - (levels[index - 1] ?? 0) > 1);
  expect(skips).toEqual([]);
});

test.each(A11Y_PATHS)(
  "website ids on %s are unique, and every reference to one resolves",
  async (path) => {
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
  },
);

const THEMES = ["light", "dark"] as const;

test.each(
  THEMES.flatMap((theme) =>
    ["text", "muted", "time-live", "time-aging", "time-old"].map((name) => [theme, name] as const),
  ),
)("website %s theme: %s has at least 4.5:1 contrast on the page", (theme, name) => {
  const colour = themes()[THEMES.indexOf(theme)] ?? {};
  const ratio = contrast({ text: colour[name] ?? "", background: colour.page ?? "" });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
});

test.each(
  THEMES.flatMap((theme) =>
    ["stock-bus", "stock-rail", "stock-light-rail", "stock-share-taxi"].map(
      (stock) => [theme, stock] as const,
    ),
  ),
)("website %s theme: ink has at least 7:1 contrast on %s", (theme, stock) => {
  const colour = themes()[THEMES.indexOf(theme)] ?? {};
  const ratio = contrast({ text: colour.ink ?? "", background: colour[stock] ?? "" });
  expect(ratio).toBeGreaterThanOrEqual(7);
});

test("website shows the configured address in every app's steps", async () => {
  const page = await html("/");
  expect(page.split(MCP_URL)).toHaveLength(APPS.length + 1);
  expect(copyText({ app: "claude-code", mcpUrl: MCP_URL })).toBe(
    `claude mcp add --scope user --transport http israel-transit ${MCP_URL}`,
  );
  expect(JSON.parse(copyText({ app: "grok-build", mcpUrl: MCP_URL }))).toEqual({
    mcpServers: { "israel-transit": { url: MCP_URL } },
  });
});

test.each(["grok-bot", "muse"] as const)("website copy text for %s holds the address", (app) => {
  expect(copyText({ app, mcpUrl: MCP_URL })).toContain(` ${MCP_URL}`);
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
  const answers = await Promise.all(
    fonts.map(async (url) => {
      const font = await fetch(`${origin}${url}`);
      await font.bytes();
      return {
        status: font.status,
        type: font.headers.get("content-type"),
        immutable: font.headers.get("cache-control")?.includes("immutable"),
      };
    }),
  );
  expect(answers).toEqual(fonts.map(() => ({ status: 200, type: "font/woff2", immutable: true })));
});

test("website lets the MCP server's view load its fonts, and only its fonts, from another origin", async () => {
  const css = await (await fetch(`${origin}${assetUrl("site.css")}`)).text();
  const font = /url\("([^"]+\.woff2)"\)/.exec(css)?.[1] ?? "";
  const fontAnswer = await fetch(`${origin}${font}`);
  await fontAnswer.bytes();
  const cssAnswer = await fetch(`${origin}${assetUrl("site.css")}`);
  await cssAnswer.text();
  expect(
    [fontAnswer, cssAnswer].map((answer) => answer.headers.get("cross-origin-resource-policy")),
  ).toEqual(["cross-origin", "same-origin"]);
  expect(
    [fontAnswer, cssAnswer].map((answer) => answer.headers.get("access-control-allow-origin")),
  ).toEqual(["*", null]);
});

test.each([
  ["/favicon.ico", "image/x-icon"],
  ["/apple-touch-icon.png", "image/png"],
] as const)("website serves its icon at %s, where browsers ask for it", async (path, type) => {
  expect(await html("/")).toContain(`href="${path}"`);
  const icon = await fetch(`${origin}${path}`);
  expect(icon.status).toBe(200);
  expect(icon.headers.get("content-type")).toBe(type);
  expect((await icon.bytes()).length).toBeGreaterThan(100);
});

test("website answers 404 with a page for an unknown address", async () => {
  const response = await fetch(`${origin}/nothing/here`);
  expect(response.status).toBe(404);
  const page = await response.text();
  expect(page).toContain("<title>הדף לא נמצא</title>");
  expect(page).toContain('<html lang="he" dir="rtl">');
  expect(linksTo({ page, selector: ".card .button" })).toEqual(["/"]);
  // The header has only the other language; privacy and accessibility are in the footer.
  expect(pageHeader(page)).not.toContain("<nav");
  expect(linksTo({ page, selector: "header .other" })).toEqual(["/en"]);
  expect(pageFooter(page)).toContain('href="/privacy"');
  expect(pageFooter(page)).toContain('href="/accessibility"');
  // One language only: none of the English words.
  expect(page).not.toContain(CONTENT.en.notFound.text);
  // Line 404 is in the timetable, and no real bus ever came.
  expect(page).toContain('class="printed ');
  expect(page).not.toContain('class="hole ');
  const drawing = /src="(\/assets\/[^"]+\.svg)"/.exec(page)?.[1] ?? "";
  expect((await fetch(`${origin}${drawing}`)).headers.get("content-type")).toBe("image/svg+xml");
});

test("website answers 404 in English under /en, with the English header and footer", async () => {
  const response = await fetch(`${origin}/en/nothing`);
  expect(response.status).toBe(404);
  const page = await response.text();
  expect(page).toContain('<html lang="en" dir="ltr">');
  expect(page).toContain(`<title>${CONTENT.en.notFound.title}</title>`);
  expect(linksTo({ page, selector: ".card .button" })).toEqual(["/en"]);
  expect(pageHeader(page)).not.toContain("<nav");
  expect(linksTo({ page, selector: "header .other" })).toEqual(["/"]);
  expect(pageFooter(page)).toContain('href="/en/privacy"');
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
  await Promise.all(
    [...PAGE_PATHS, "/apple-touch-icon.png", "/nope", "/assets/x/unknown.css"].map(bodySize),
  );
  const allowed = new Set(SENT_SERIES.map((series) => JSON.stringify(series)));
  expect(sentCounted.length).toBeGreaterThan(0);
  expect(sentCounted.filter((entry) => !allowed.has(JSON.stringify(entry.attributes)))).toEqual([]);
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
  expect([...ASSETS.values()].filter((asset) => sentTypeOf(asset.type) === "other")).toEqual([]);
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

test.each(PAGE_PATHS)(
  "website lets Cloudflare keep %s for 6 hours, but browsers check every time",
  async (path) => {
    const response = await fetch(`${origin}${path}`);
    await response.text();
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBe("max-age=21600");
  },
);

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

test("website serves a sitemap of every page, each naming its other language as its translation", async () => {
  const response = await fetch(`${origin}/sitemap.xml`);
  expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");
  expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
  const xml = await response.text();
  expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])).toEqual(
    PAGES.map((page) => `https://transit.example.org${page.path}`),
  );
  const hreflangs = ["he", "en", "x-default"];
  expect(
    hreflangs.map((hreflang) => xml.match(new RegExp(`hreflang="${hreflang}"`, "g"))?.length),
  ).toEqual(hreflangs.map(() => PAGES.length));
  expect(xml).toContain('hreflang="en" href="https://transit.example.org/en"');
  expect(xml).toContain('hreflang="en" href="https://transit.example.org/en/privacy"');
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
  const missing = await (await fetch(`${origin}/no-such-page`)).text();
  const headers = ["cf-ray", "cf-connecting-ip", "cdn-loop"];
  const outside = await Promise.all(
    headers.map(async (header) => {
      const answer = await fetch(`${origin}/internal/health`, { headers: { [header]: "x" } });
      return { status: answer.status, same: (await answer.text()) === missing };
    }),
  );
  expect(outside).toEqual(headers.map(() => ({ status: 404, same: true })));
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
  const headings = ["## Connect", "## Tools", "## Data sources", "## Pages", "## Optional"];
  expect(headings.filter((heading) => !text.includes(`\n${heading}\n`))).toEqual([]);
});

test("llms.txt lists exactly the MCP server's tools that assistants may call", () => {
  expect(LLMS_TOOLS.map(([name]) => name)).toEqual(
    TOOLS.filter((tool) => !tool.appOnly).map((tool) => tool.listing.name),
  );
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

test.each([...A11Y_PATHS, "/internal/health", "/assets/x/site.css", "/robots.txt"])(
  "website sends HSTS for a year on %s, without subdomains or preload",
  async (path) => {
    const response = await fetch(`${origin}${path}`);
    expect(response.headers.get("strict-transport-security")).toBe("max-age=31536000");
    await response.text();
  },
);

test("website sends HSTS when it counts", async () => {
  const countAnswer = await fetch(`${origin}/count/he/view/page`, { method: "POST" });
  expect(countAnswer.headers.get("strict-transport-security")).toBe("max-age=31536000");
});

test.each(["/", "/en"])(
  "website home page %s header lists its sections, not privacy or accessibility",
  async (path) => {
    const top = pageHeader(await html(path));
    expect(top).toContain('href="#add"');
    expect(top).not.toMatch(/privacy|accessibility/);
  },
);

test("website home page has no privacy or accessibility section", async () => {
  const page = await html("/");
  expect(page).not.toContain('id="privacy"');
  expect(page).not.toContain('id="accessibility"');
});

// 320 px wide, the narrowest screen axe checks, fits about 32 characters of links (measured:
// "איך מוסיפים", "מה לשאול" and "מאיפה הנתונים" fit; below 320 px the row wraps).
const ONE_LINE_CHARACTERS = 32;

test.each(["he", "en"] as const)(
  "website home page header links fit on one line on a phone in %s, and lead to the sections",
  async (language) => {
    const { jump } = CONTENT[language];
    const page = await html(language === "he" ? "/" : "/en");
    const links = Object.entries(jump);
    expect(
      elements({ page, selector: "header nav a" }).map(({ attributes, text }) => [
        attributes["href"],
        text,
      ]),
    ).toEqual(links.map(([id, label]) => [`#${id}`, label]));
    expect(links.filter(([id]) => !page.includes(`id="${id}"`))).toEqual([]);
    expect(Object.values(jump).join("").length).toBeLessThanOrEqual(ONE_LINE_CHARACTERS);
  },
);

test.each(A11Y_PATHS)(
  "website links privacy and accessibility from the footer of %s, in its language",
  async (path) => {
    const english = path.startsWith("/en");
    const bottom = pageFooter(await html(path));
    expect(bottom).toContain(`href="${english ? "/en/privacy" : "/privacy"}"`);
    expect(bottom).toContain(`href="${english ? "/en/accessibility" : "/accessibility"}"`);
  },
);

test.each(PAGES.filter((entry) => entry.kind !== "home").map((page) => [page.path, page] as const))(
  "website policy page %s has one language, a language link to its translation, and a way home",
  async (path, page) => {
    const response = await fetch(`${origin}${path}`);
    expect(response.status).toBe(200);
    const text = await response.text();
    const content = CONTENT[page.language];
    const policy = page.kind === "privacy" ? content.privacy : content.accessibility;
    const other = PAGES.find(
      (entry) => entry.kind === page.kind && entry.language !== page.language,
    );
    expect(text).toContain(`<html lang="${page.language}"`);
    expect(elements({ page: text, selector: "h1" })).toMatchObject([
      { attributes: { id: "main", tabindex: "-1" }, text: policy.title },
    ]);
    expect(text).toContain(policy.updated);
    expect(pageHeader(text)).not.toContain("<nav");
    expect(linksTo({ page: text, selector: "header .other" })).toEqual([other?.path]);
    expect(linksTo({ page: text, selector: ".card .button" })).toEqual([
      page.language === "en" ? "/en" : "/",
    ]);
    const otherContent = CONTENT[page.language === "he" ? "en" : "he"];
    const otherPolicy = page.kind === "privacy" ? otherContent.privacy : otherContent.accessibility;
    expect(text).not.toContain(otherPolicy.lead);
  },
);

test.each([
  ["he", ["דף הבית", "מדיניות הפרטיות", "הצהרת הנגישות", "דף 404"]],
  ["en", ["home page", "privacy policy", "accessibility statement", "404 page"]],
] as const)(
  "website accessibility statement in %s names every page axe checks",
  (language, names) => {
    const checked = CONTENT[language].accessibility.sections
      .flatMap((section) => section.paragraphs ?? [])
      .join(" ");
    // A new kind of page needs its name here, and in the statement.
    expect(names).toHaveLength(PAGE_KINDS.length + 1);
    expect(names.filter((name) => !checked.includes(name))).toEqual([]);
  },
);

test("axe checks every address the website answers with an HTML page", async () => {
  const silent = { add: () => undefined, addAmount: () => undefined };
  const routes = new Website({
    mcpUrl: MCP_URL,
    siteUrl: "https://transit.example.org",
    interactions: new Interactions({ counter: silent }),
    sent: new SentBytes({ counter: silent }),
    guard: { blocks: () => false },
  }).routes();
  const fixed = Object.keys(routes).filter((path) => !path.includes(":") && !path.includes("*"));
  const answers = await Promise.all(
    fixed.map(async (path) => {
      const response = await fetch(`${origin}${path}`);
      await response.arrayBuffer();
      const page =
        response.headers.get("content-type")?.startsWith("text/html") && response.status === 200;
      return page ? [path] : [];
    }),
  );
  const htmlPaths = answers.flat();
  expect(htmlPaths.length).toBeGreaterThan(0);
  expect(htmlPaths.filter((path) => !A11Y_PATHS.includes(path))).toEqual([]);
});

test.each(A11Y_PATHS.filter((entry) => !PAGES.some((page) => page.path === entry)))(
  "axe checks the 404 page at %s",
  async (path) => {
    const response = await fetch(`${origin}${path}`);
    await response.text();
    expect(response.status).toBe(404);
  },
);
