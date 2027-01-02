import { expect, test } from "bun:test";
import { lint } from "./lint.ts";
import { lintAstro, lintCss } from "./lint-styles.ts";

const BRAND_FILE = "packages/brand/src/atoms/Example/example.client.js";
const FLAT = "The look is a flat printed card, without shadows.";
const LINES = "var(--line), var(--line-close), var(--line-one), var(--line-display)";
const PAGES_OWN = `Leave it out, so that it is the page's, or use one from tokens.css: ${LINES}.`;
const WEIGHTS = "Our fonts are loaded in two weights: var(--weight-regular) or var(--weight-bold).";
const FONTS = "Use var(--body), or var(--display) for a headline without a number.";

test.each([
  ["a gap in px", "gap: 12px", "`12px` is written by hand. Use var(--space-12)."],
  ["a gap in rem", "row-gap: 0.75rem", "`0.75rem` is written by hand. Use var(--space-12)."],
  [
    "a gap between two steps",
    "margin-block-start: 13px",
    "`13px` is written by hand. No spacing step is 13px. The nearest: var(--space-12), 12px, or var(--space-16), 16px.",
  ],
  [
    "a length inside calc()",
    "padding: calc(var(--space-8) + 4px)",
    "`4px` is written by hand. Use var(--space-4).",
  ],
  [
    "a length that a var() falls back to",
    "padding: var(--margin, 16px)",
    "`16px` is written by hand. Use var(--space-16).",
  ],
  [
    "a negative margin",
    "margin-inline: -8px",
    "`-8px` is written by hand. Use calc(-1 * var(--space-8)).",
  ],
  ["a type size", "font-size: 1.25rem", "`1.25rem` is written by hand. Use var(--type-title)."],
  [
    "a type size in font",
    "font: var(--weight-bold) 1rem / var(--line) var(--body)",
    "`1rem` is written by hand. Use var(--type-body).",
  ],
  [
    "a type size by name",
    "font-size: large",
    "`large` is written by hand. Use a type size from tokens.css.",
  ],
  ["a weight", "font-weight: 700", "`700` is written by hand. Use var(--weight-bold)."],
  [
    "a weight by name",
    "font-weight: normal",
    "`normal` is written by hand. Use var(--weight-regular).",
  ],
  ["a weight our fonts don't have", "font-weight: 600", `\`600\` is written by hand. ${WEIGHTS}`],
  [
    "a weight that follows another",
    "font-weight: bolder",
    `\`bolder\` is written by hand. ${WEIGHTS}`,
  ],
  [
    "a weight in font",
    "font: 400 var(--type-body) / var(--line) var(--body)",
    "`400` is written by hand. Use var(--weight-regular).",
  ],
  ["a line height", "line-height: 1.2", `\`1.2\` is written by hand. ${PAGES_OWN}`],
  [
    "a line height in rem",
    "line-height: 1.125rem",
    `\`1.125rem\` is written by hand. ${PAGES_OWN}`,
  ],
  ["a line height in percent", "line-height: 120%", `\`120%\` is written by hand. ${PAGES_OWN}`],
  [
    "the browser's line height",
    "line-height: normal",
    `\`normal\` is written by hand. ${PAGES_OWN}`,
  ],
  [
    "a line height in font",
    "font: var(--weight-bold) var(--type-body) / 1.25 var(--body)",
    `\`1.25\` is written by hand. Use a line height from tokens.css: ${LINES}.`,
  ],
  [
    "the height of a button",
    "min-block-size: 2.75rem",
    "`2.75rem` is written by hand. Use var(--tap), the least height of what a finger presses.",
  ],
  [
    "the height of a button in px",
    "height: 44px",
    "`44px` is written by hand. Use var(--tap), the least height of what a finger presses.",
  ],
  ["a font", 'font-family: "Miriam Libre"', `\`"Miriam Libre"\` is written by hand. ${FONTS}`],
  ["a corner", "border-radius: 3px", "`3px` is written by hand. Use var(--corner)."],
  ["an edge", "border: 2px solid", "`2px` is written by hand. Use var(--edge)."],
  ["a colour", "color: #000", "`#000` is written by hand. Use var(--ink)."],
  ["a colour by name", "background: white", "`white` is written by hand. Use var(--paper)."],
  [
    "a colour of one theme",
    "color: #1B1B1B",
    "`#1B1B1B` is written by hand. Use var(--page), which is this colour in one of the two themes.",
  ],
  [
    "a colour that is no token",
    "border-color: rgb(1 2 3 / 50%)",
    "`rgb(1 2 3 / 50%)` is written by hand. No token has this colour: take one that does the same job from tokens.css.",
  ],
  ["a shadow", "box-shadow: 0 1px 2px var(--ink)", `\`box-shadow\` is written by hand. ${FLAT}`],
  [
    "a token with another value",
    "--space-12: 1rem",
    "`--space-12` is written by hand. It is a token, so only tokens.css says what it is.",
  ],
])("use-tokens refuses %s in a stylesheet", async (_name, declaration, problem) => {
  const said = await lintCss(`.example {\n  ${declaration};\n}\n`);
  expect(said.map((line) => line.replace(/^2:\d+ /, ""))).toEqual([problem]);
});

test.each([
  [
    "tokens",
    "padding: var(--space-4) calc(-1 * var(--space-2)); font: var(--weight-bold) var(--type-body) / var(--line-close) var(--body)",
  ],
  ["nothing at all", "margin: 0 auto; padding: 0px; border: none; border-radius: 0"],
  ["a space that belongs to its text", "margin-inline-end: 0.5em; padding-inline-start: 1.25em"],
  [
    "a share of what is around it",
    "padding: 5%; border-radius: 50%; gap: clamp(var(--space-8), 3vw, var(--space-24))",
  ],
  [
    "the colour of the text around it",
    "color: inherit; border-color: transparent; fill: currentColor",
  ],
  ["a colour of the reader's system", "border-color: ButtonText; background: Canvas"],
  ["a mix of tokens", "background: color-mix(in srgb, var(--text) 5%, var(--page))"],
  ["the black of a mask", "mask-image: linear-gradient(90deg, #0000, #000 1rem)"],
  [
    "a size, which has no token",
    "inline-size: 13px; min-block-size: 3.25rem; aspect-ratio: 1 / 1; flex: 1 0 auto",
  ],
  [
    "a small drawing, centred by half of its own size",
    "inline-size: 14px; margin-inline-start: -7px",
  ],
  [
    "half a line, and the font of the text around it",
    "inset-block-start: calc(var(--line-close) * 0.5em); line-height: calc(var(--line) * 2); font: inherit; font-weight: inherit",
  ],
  ["a name that is no colour", "animation: tan 1s; grid-area: red"],
])("use-tokens allows %s", async (_name, declarations) => {
  expect(await lintCss(`.example {\n  ${declarations};\n}\n`)).toEqual([]);
});

test("use-tokens reads a name of the file's own as what it is used for, through another one too", async () => {
  const code =
    ".a { --unit: 20px; --half: calc(var(--unit) / 2); --wide: 20px; }\n.b { gap: var(--half); inline-size: var(--wide); }\n";
  expect(await lintCss(code)).toEqual(["1:14 `20px` is written by hand. Use var(--space-20)."]);
});

test("use-tokens names the steps where a layout may change", async () => {
  const code = `@media (min-width: 600px) { .a { gap: 0; } }
@container (width >= 40rem) { .a { gap: 0; } }
@container (width >= 36rem) { .a { gap: 0; } }
@container (width < 48rem) { .a { gap: 0; } }
@media (--sm) { .a { gap: 0; } }
@media (prefers-contrast: more) { .a { gap: 0; } }
`;
  expect(await lintCss(code)).toEqual([
    "1:8 `(min-width: 600px)` is written by hand. Name one of the five steps: (--sm), (--md), (--lg), (--xl), (--2xl).",
    "2:12 `(width >= 40rem)` is written by hand. Ask about one of the five steps: (width >= 36rem), (width >= 48rem), (width >= 64rem), (width >= 80rem), (width >= 96rem).",
  ]);
});

test("use-tokens takes an exception that says why, and only while it is one", async () => {
  const code = `.a {
  /* eslint-disable-next-line transit/use-tokens -- as wide as the picture */
  gap: 13px;
  /* eslint-disable-next-line transit/use-tokens */
  row-gap: 13px;
  /* eslint-disable-next-line transit/use-tokens -- it was 13px once */
  column-gap: var(--space-12);
}
`;
  expect(await lintCss(code)).toEqual([
    "4:3 Say why this is an exception: `eslint-disable-next-line transit/use-tokens -- the reason`.",
    "6:3 Unused eslint-disable directive (no problems were reported from 'transit/use-tokens').",
  ]);
});

test("use-tokens reads the styles of a page: its attributes, its drawings, its style and its script", async () => {
  const code = `---
const size = 3;
---

<p style="gap: 12px; color: red">x</p>
<p style={size > 2 ? "gap: 4px" : "gap: var(--space-4)"}>x</p>
<p style={{ fontSize: "1rem", padding: \`\${size}px\` }}>x</p>
<svg><path fill="#fff" stroke="none"></path></svg>
<style>
  p { gap: 8px; }
</style>
<script>
  document.body.style.gap = "2px";
</script>
`;
  const said = await lintAstro(code);
  expect(said.map((line) => line.slice(0, line.indexOf(" is")))).toEqual([
    "5:10 `12px`",
    "5:10 `red`",
    "6:22 `4px`",
    "7:23 `1rem`",
    "7:40 `${…}px`",
    "8:17 `#fff`",
    "13:29 `2px`",
    "10:12 `8px`",
  ]);
});

test.each([
  ["a property", 'node.style.gap = "12px";'],
  ["a property by its CSS name", 'node.style.setProperty("font-size", "1rem");'],
  ["a weight as a number", "node.style.fontWeight = 700;"],
  ["a line height as a number", "Object.assign(node.style, { lineHeight: 1.2 });"],
  ["a whole text", 'node.style.cssText = "gap: 12px";'],
  ["an attribute", 'node.setAttribute("stroke", "#000");'],
  ["the attributes of a drawing", 'draw({ tag: "path", fill: "#000" });'],
  ["one side of a choice", 'draw({ stroke: node.id ? "var(--ink)" : "#fff" });'],
  ["styles in an object", 'Object.assign(node.style, { gap: "12px" });'],
  ["a width of the window", 'matchMedia("(width >= 600px)");'],
])("use-tokens refuses %s that a script writes by hand", async (_name, line) => {
  const code = `/** Example. */\nexport function example(node, draw) {\n  ${line}\n}\n`;
  const said = await lint({ code, file: BRAND_FILE });
  expect(said.map((problem) => problem.split(":")[0])).toEqual(["use-tokens"]);
});

test.each([
  ["tokens", 'node.style.gap = "var(--space-12)"; draw({ fill: "var(--ink)", stroke: "none" });'],
  [
    "a name it hands to the stylesheet",
    'node.style.setProperty("--inset-top", `${node.offsetTop}px`);',
  ],
  ["a size", "node.style.blockSize = `${node.offsetTop}px`;"],
  ["a question about the theme", 'matchMedia("(prefers-color-scheme: dark)");'],
])("use-tokens allows %s in a script", async (_name, line) => {
  const code = `/** Example. */\nexport function example(node, draw) {\n  ${line}\n}\n`;
  expect(await lint({ code, file: BRAND_FILE })).toEqual([]);
});

test("use-tokens leaves code alone that draws nothing", async () => {
  const code = `/** Example. */\nexport function example(): object {\n  return { color: "#000" };\n}\n`;
  expect(await lint({ code, file: "packages/logger/src/example.ts" })).toEqual([]);
});
