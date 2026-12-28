import { expect, test } from "bun:test";
import { DARK, LIGHT, colorCss } from "@transit/brand";
import { readConfig } from "../src/config.ts";
import { TOOLS } from "../src/tools/index.ts";
import { readTransitView, transitViewHtml, transitViewResource } from "../src/ui/view.ts";
import { ASSETS } from "../../website/src/assets.ts";
import type { SiteOriginCase } from "./view.test.types.ts";
import VIEW_SOURCE from "../src/ui/transit-view.html" with { type: "text" };

const SITE = "https://transit.example.org";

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

test("view and website take their colours from the same palette, light and dark", () => {
  const view = transitViewHtml(undefined);
  const site = websiteText("site.css");
  expect(view).toContain(colorCss({ dark: "attribute" }));
  expect(site).toContain(colorCss({ dark: "media" }));
  // Neither sets a colour of its own on top of the palette.
  const own = [...Object.keys(LIGHT), ...Object.keys(DARK)].map((name) => `--${name}:`);
  const count = (css: string): number =>
    own.reduce((total, name) => total + css.split(name).length - 1, 0);
  expect([count(view), count(site)]).toEqual([
    count(colorCss({ dark: "attribute" })),
    count(colorCss({ dark: "media" })),
  ]);
});

test("view speaks Hebrew right to left and English left to right", () => {
  const html = transitViewHtml(undefined);
  expect(html).toContain('<html lang="he" dir="rtl">');
  // The code is read in the source: the page is sent minified, with short names.
  expect(VIEW_SOURCE).toContain('root.dir = lang === "he" ? "rtl" : "ltr";');
  expect(html).toContain('live:"הגעות בזמן אמת"');
  expect(html).toContain('live:"Live arrivals"');
});

test.each(["show_stop_view", "show_line_map"])(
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
  expect(html).toContain('availableDisplayModes:["inline","fullscreen"]');
  expect(html).toContain('"ui/request-display-mode"');
});

test("view page is sent minified, and its script still parses", () => {
  const html = transitViewHtml(undefined);
  const script = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));
  expect(html).not.toContain("/**");
  expect(script.split("\n").length).toBeLessThan(5);
  expect(() => new Bun.Transpiler({ loader: "js" }).scan(script)).not.toThrow();
});
