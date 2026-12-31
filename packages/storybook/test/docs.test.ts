import { Glob } from "bun";
import { expect, test } from "bun:test";

const BRAND = new URL("../../brand/src/", import.meta.url).pathname;
const STORIES = new URL("../src/", import.meta.url).pathname;
/** What every page answers, in this order, so a reader knows where to look. */
const PARTS = [
  "When to use it",
  "Try it",
  "Every state",
  "How to use it",
  "Accessibility",
  "Made of, and used in",
];

/** Every component there is, as "level/Name/Name". */
const components = [...new Glob("{atoms,molecules,organisms}/*/*.astro").scanSync(BRAND)]
  .map((file) => file.replace(".astro", ""))
  .toSorted();

/** The text of a file, or nothing when it isn't there. */
async function read(path: string): Promise<string> {
  const file = Bun.file(path);
  return (await file.exists()) ? await file.text() : "";
}

test("docs find the components", () => {
  expect(components.length).toBeGreaterThan(8);
});

test.each(components)("docs have a page for %s, with every part in order", async (component) => {
  const page = await read(`${STORIES}${component}.mdx`);
  expect([...page.matchAll(/^## (.+)$/gm)].map((match) => match[1])).toEqual(PARTS);
});

test.each(components)("docs of %s show every story it has", async (component) => {
  const stories = await read(`${STORIES}${component}.stories.ts`);
  const page = await read(`${STORIES}${component}.mdx`);
  const names = [...stories.matchAll(/^export const (\w+)/gm)].map((match) => match[1]);
  expect(names).toContain("TryIt");
  expect(names.filter((name) => !page.includes(`<Canvas of={Stories.${name}} />`))).toEqual([]);
});

test.each(components)("docs of %s name every part a script can fill", async (component) => {
  const source = await read(`${BRAND}${component}.astro`);
  const page = await read(`${STORIES}${component}.mdx`);
  const places = [...source.matchAll(/data-(?:part|word)="[^"]+"/g)].map((match) => match[0]);
  expect(places.filter((place) => !page.includes(`\`${place}\``))).toEqual([]);
});
