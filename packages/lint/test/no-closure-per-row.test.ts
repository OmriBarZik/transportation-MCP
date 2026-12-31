import { expect, test } from "bun:test";
import { FEED_FILE, OTHER_FILE, lint } from "./lint.ts";

test.each([
  [
    "a function in a loop",
    "for (const stop of stops) { if (words.every((word) => stop.includes(word))) { found.push(stop); } }",
    ["no-closure-per-row: stop"],
  ],
  [
    "a function inside a map over the rows",
    "found.push(...stops.map((stop) => words.filter((word) => stop.includes(word)).join()));",
    ["no-closure-per-row: stop"],
  ],
  [
    "a function in a while loop's condition",
    "let count = 0; while (words.some((word) => word.length > count)) { count++; }",
    ["no-closure-per-row: count"],
  ],
])("no-closure-per-row refuses %s", async (_name, body, problems) => {
  const code = `export function search(stops: string[], words: string[], found: string[]): void { ${body} }`;
  expect(await lint({ code, file: FEED_FILE })).toEqual(problems);
});

test.each([
  ["one callback over the rows", "found.push(...stops.filter((stop) => words.includes(stop)));"],
  [
    "a function in a loop that captures nothing",
    "for (const stop of stops) { found.push(...stop.split(',').filter((part) => part.length > 2)); }",
  ],
  [
    "the list a loop goes over",
    "for (const stop of stops.filter((item) => words.includes(item))) { found.push(stop); }",
  ],
  [
    "a function made before the loop",
    "const isWord = (text: string): boolean => words.includes(text); for (const stop of stops) { if (isWord(stop)) { found.push(stop); } }",
  ],
])("no-closure-per-row allows %s", async (_name, body) => {
  const code = `export function search(stops: string[], words: string[], found: string[]): void { ${body} }`;
  expect(await lint({ code, file: FEED_FILE })).toEqual([]);
});

test("no-closure-per-row holds only where the feed and Stride are read", async () => {
  const code =
    "export function search(stops: string[], words: string[]): boolean { for (const stop of stops) { if (words.some((word) => stop.includes(word))) { return true; } } return false; }";
  expect(await lint({ code, file: OTHER_FILE })).toEqual([]);
});
