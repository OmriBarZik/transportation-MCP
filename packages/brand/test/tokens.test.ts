import { Glob } from "bun";
import { expect, test } from "bun:test";
import { FALLBACK_FACES, FONT_FACES, TOKENS_CSS } from "../src/index.ts";
import { shrinkSvg, svgFiles } from "../scripts/svg.ts";

const ROOT = new URL("../../../", import.meta.url).pathname;
const names = new Set([...TOKENS_CSS.matchAll(/^ +(--[a-z\d-]+):/gm)].map((match) => match[1]));

test("tokens name every font a rule loads, ours first and then its resized fallbacks", () => {
  const families = [
    ...FONT_FACES.map((face) => face.family),
    ...FALLBACK_FACES.map((face) => `${face.family} ${face.from}`),
  ];
  expect([...new Set(families)].filter((family) => !TOKENS_CSS.includes(family))).toEqual([]);
});

// The view's stylesheet is in a folder of its own, beside the server's code.
const PLACES = ["{packages,servers}/*/src/**/*.css", "servers/*/view/src/**/*.css"];
const sheets = PLACES.flatMap((place) => [...new Glob(place).scanSync(ROOT)]);

test("tokens are the only spacing, type, corner and edge names a stylesheet asks for", async () => {
  const texts = await Promise.all(sheets.map(async (path) => await Bun.file(ROOT + path).text()));
  const asked = texts.flatMap((text) =>
    [...text.matchAll(/var\((--(?:space|type|corner|edge)[a-z\d-]*)/g)].map((match) => match[1]),
  );
  expect(asked.length).toBeGreaterThan(100);
  expect([...new Set(asked)].filter((name) => !names.has(name))).toEqual([]);
});

test.each(sheets)("tokens hold every gap, margin and padding of %s", async (path) => {
  const text = await Bun.file(ROOT + path).text();
  const spaces = [
    ...text.matchAll(
      /(?<![\w-])(?:(?:row-|column-)?gap|(?:scroll-)?(?:margin|padding)[\w-]*): ([^;]+);/g,
    ),
  ];
  // A length below zero centres a drawing on its place, by half of its own size.
  const own = spaces.filter(([, value = ""]) =>
    /(?<![\w.-])[\d.]+(?:rem|px)\b/.test(value.replaceAll(/\b0px/g, "")),
  );
  expect(own.map(([rule]) => rule)).toEqual([]);
});

const files = await svgFiles();

test("brand svg files are found", () => {
  expect(files.length).toBeGreaterThan(7);
});

test.each(files)("brand svg %p is as small as it gets (else run: bun run svg)", async (path) => {
  const svg = await Bun.file(path).text();
  expect(shrinkSvg(svg)).toBe(svg);
});
