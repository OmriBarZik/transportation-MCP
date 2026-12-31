import { Glob } from "bun";
import { expect, test } from "bun:test";
import { VIEWPORTS } from "../src/index.ts";
import type { ConditionsProps } from "./viewports.test.types.ts";

const ROOT = new URL("../../../", import.meta.url).pathname;
const VIEWPORTS_CSS = await Bun.file(
  new URL("../src/tokens/viewports.css", import.meta.url),
).text();
const PLACES = ["{packages,servers}/*/src/**/*.css", "servers/*/view/src/**/*.css"];
const sheets = PLACES.flatMap((place) => [...new Glob(place).scanSync(ROOT)]).filter(
  (path) => !path.endsWith("/viewports.css"),
);

/** The conditions of every `@media` or `@container` in a stylesheet, without its comments. */
async function conditions({ path, rule }: ConditionsProps): Promise<string[]> {
  const text = (await Bun.file(ROOT + path).text()).replaceAll(/\/\*.*?\*\//gs, "");
  return [...text.matchAll(new RegExp(`@${rule}([^{]+)\\{`, "g"))].map((match) =>
    (match[1] ?? "").trim(),
  );
}

test("viewports are Bootstrap 6's five steps", () => {
  expect(VIEWPORTS).toEqual({ sm: 576, md: 768, lg: 1024, xl: 1280, "2xl": 1536 });
});

test.each(Object.entries(VIEWPORTS))("viewports: below %s ends where it starts", (name, pixels) => {
  expect(VIEWPORTS_CSS).toContain(`--below-${name} (width < ${pixels / 16}rem);`);
});

test("viewports find the stylesheets", () => {
  expect(sheets.length).toBeGreaterThan(30);
});

test.each(sheets)("viewports: %s writes no width of its own in @media", async (path) => {
  const asked = await conditions({ path, rule: "media" });
  expect(asked.filter((condition) => /width|height/.test(condition))).toEqual([]);
});

test.each(sheets)("viewports: %s asks @container only about one of the steps", async (path) => {
  const steps = Object.values(VIEWPORTS).map((pixels) => `(width >= ${pixels / 16}rem)`);
  const asked = await conditions({ path, rule: "container" });
  expect(asked.filter((condition) => !steps.includes(condition))).toEqual([]);
});

test("viewports: a component never asks how wide the window is", async () => {
  const parts = sheets.filter((path) => /\/(?:atoms|molecules|organisms)\//.test(path));
  const asked = await Promise.all(
    parts.map(async (path) => await conditions({ path, rule: "media" })),
  );
  expect(asked.flat().filter((condition) => condition.includes("--"))).toEqual([]);
});
