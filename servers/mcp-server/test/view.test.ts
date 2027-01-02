import { Glob } from "bun";
import { expect, test } from "bun:test";
import { TOKENS_CSS } from "@transit/brand";
import { readConfig } from "../src/config.ts";
import { TOOLS } from "../src/tools/index.ts";
import { readTransitView, transitViewHtml, transitViewResource } from "../src/ui/view.ts";
import { ASSETS } from "../../website/src/assets.ts";
import type { SiteOriginCase } from "./view.test.types.ts";

const ICONS = new URL("../../../packages/brand/src/icons/", import.meta.url).pathname;
const SITE = "https://transit.example.org";
/** The code is read in the source: the page is sent minified, with short names. */
const VIEW_SOURCE = await Bun.file(new URL("../view/src/view.client.js", import.meta.url)).text();

/** The text of a website asset. */
function websiteText(name: string): string {
  const body = ASSETS.get(name)?.body;
  return typeof body === "string" ? body : new TextDecoder().decode(body);
}

test.each<SiteOriginCase>([
  { env: {}, origin: undefined },
  { env: { PUBLIC_MCP_URL: `${SITE}/mcp` }, origin: SITE },
  {
    env: { PUBLIC_MCP_URL: `${SITE}/mcp`, PUBLIC_SITE_URL: "https://other.example" },
    origin: "https://other.example",
  },
])("view config finds the website's origin in %o", ({ env, origin }) => {
  expect(readConfig(env).siteOrigin).toBe(origin);
});

test("view without the website's address uses the app's font and loads only map tiles", () => {
  const html = transitViewHtml(undefined);
  expect(html).not.toContain("@font-face");
  expect(transitViewResource(undefined)).toMatchObject({
    _meta: {
      ui: { prefersBorder: true, csp: { resourceDomains: ["https://tile.openstreetmap.org"] } },
    },
  });
});

test("view loads the website's own font files, at the website's addresses, and declares the website", () => {
  const view = readTransitView(SITE).contents[0];
  const html = view && "text" in view ? view.text : "";
  const viewFonts = [...html.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1]);
  const siteFonts = [...websiteText("site.css").matchAll(/url\("([^"]+)"\)/g)].map(
    (match) => `${SITE}${match[1]}`,
  );
  expect(viewFonts).toHaveLength(6);
  expect(viewFonts).toEqual(siteFonts);
  expect(view).toMatchObject({
    _meta: {
      ui: {
        prefersBorder: true,
        csp: { resourceDomains: ["https://tile.openstreetmap.org", SITE] },
      },
    },
  });
});

test("view and website both start from the brand's tokens, and set none of them again", () => {
  const view = transitViewHtml(SITE);
  const site = websiteText("site.css");
  const names = [...TOKENS_CSS.matchAll(/(--[a-z\d-]+):/g)].map((match) => `${match[1]}:`);
  const times = (css: string): number[] => names.map((name) => css.split(name).length - 1);
  // Both are minified, so only the names are the same text.
  expect(times(site)).toEqual(times(TOKENS_CSS));
  expect(times(view)).toEqual(times(TOKENS_CSS));
});

test("view draws the brand's icons, every one of them, and no drawing of its own", () => {
  const html = transitViewHtml(undefined);
  const names = [...html.matchAll(/<svg [^>]*data-icon="([a-z]+)" aria-hidden="true"/g)].map(
    (match) => match[1] ?? "",
  );
  const files = [...new Glob("*.svg").scanSync(ICONS)].map((file) => file.replace(".svg", ""));
  expect([...new Set(names)].toSorted()).toEqual(files.toSorted());
  // The one other drawing is the map, which is empty until a script draws a line in it.
  expect(html.match(/<svg(?! role="img")/g)).toHaveLength(names.length);
});

test("view speaks Hebrew right to left and English left to right", () => {
  const html = transitViewHtml(undefined);
  expect(html).toContain('<html lang="he" dir="rtl">');
  expect(VIEW_SOURCE).toContain('root.dir = lang === "he" ? "rtl" : "ltr";');
  expect(html).toContain("live:`הגעות בזמן אמת`");
  expect(html).toContain("live:`Live arrivals`");
});

test.each(["show_stop_view", "show_line_map", "show_routes"])(
  "view tool %s lets the model draw the view in the user's language",
  (name) => {
    const tool = TOOLS.find((candidate) => candidate.listing.name === name);
    expect(tool?.listing.inputSchema.properties).toMatchObject({
      language: { enum: ["en", "he"] },
    });
    expect(VIEW_SOURCE).toContain("setLanguage(data.view_language)");
  },
);

test("view asks only for the tools kept for it, and for all of them", () => {
  const asked = new Set([...VIEW_SOURCE.matchAll(/"(refresh_\w+)"/g)].map((match) => match[1]));
  const kept = TOOLS.filter((tool) => tool.appOnly).map((tool) => tool.listing.name);
  expect([...asked].toSorted()).toEqual(kept.toSorted());
});

test("view tells the host it can be shown full screen, and asks for it in the host's own words", () => {
  const html = transitViewHtml(undefined);
  expect(html).toContain("availableDisplayModes:[`inline`,`fullscreen`]");
  expect(html).toContain("`ui/request-display-mode`");
});

test("view page is sent minified, with its styles and its script inside", () => {
  const html = transitViewHtml(undefined);
  const start = '<script type="module">';
  const script = html.slice(html.indexOf(start) + start.length, html.indexOf("</script>"));
  expect(html).not.toMatch(/<link|<script[^>]* src=/);
  expect(html).not.toContain("/**");
  expect(script.split("\n").length).toBeLessThan(5);
  expect(() => new Bun.Transpiler({ loader: "js" }).scan(script)).not.toThrow();
});

test("view has a script that fills Astro's blanks, and writes no tags of its own", () => {
  expect(VIEW_SOURCE).toContain("fill({");
  expect(VIEW_SOURCE).not.toMatch(/createElement\(|innerHTML|insertAdjacentHTML|setHTMLUnsafe/);
});
