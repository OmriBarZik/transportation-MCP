import { expect, test } from "bun:test";
import { lintAstro, lintCss } from "./lint-styles.ts";

const SAYS =
  'of an icon is for Icon to say, so leave it out. It has two sizes (`size="small"` is the other one), never shrinks, and turns an arrow around in Hebrew.';

test.each([
  ["a size", ".button svg { inline-size: var(--icon); }", "1:15 `inline-size`"],
  ["a size by the icon's name", '[data-icon="bus"] { height: 18px; }', "1:21 `height`"],
  ["a direction", '[dir="rtl"] .back > svg { transform: scaleX(-1); }', "1:27 `transform`"],
  ["that it never shrinks", ".row svg.mark:hover { flex: none; }", "1:23 `flex`"],
  ["one of several selectors", ".row b, .row svg { width: 1em; }", "1:20 `width`"],
  ["a selector inside another", ".row { & svg { block-size: 1em; } }", "1:16 `block-size`"],
  ["a list of them", ".row :is(img, svg) { scale: 2; }", "1:22 `scale`"],
  [
    "a size where there is room",
    ".row svg { @container (width >= 36rem) { inline-size: 1em; } }",
    "1:42 `inline-size`",
  ],
])("icon-sets-itself refuses %s", async (_name, code, place) => {
  expect(await lintCss(`${code}\n`)).toEqual([`${place} ${SAYS}`]);
});

test.each([
  ["where an icon stands, and its colour", ".row svg { position: absolute; color: var(--text); }"],
  ["the size of what is around it", ".row:has(svg) { block-size: 28px; }"],
  ["the size of something inside a drawing", ".map svg text { inline-size: 1em; }"],
  ["a drawing that is no icon", '.map > [data-part="drawing"] { inline-size: 100%; }'],
])("icon-sets-itself allows %s", async (_name, code) => {
  expect(await lintCss(`${code}\n`)).toEqual([]);
});

test("icon-sets-itself reads the style of a page", async () => {
  const code = "<p>x</p>\n<style>\n  p svg { inline-size: 1em; }\n</style>\n";
  expect(await lintAstro(code)).toEqual([`3:11 \`inline-size\` ${SAYS}`]);
});
