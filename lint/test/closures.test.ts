import { expect, test } from "bun:test";
import { join } from "node:path";
import type { LintProps } from "./closures.test.types.ts";

const ROOT = join(import.meta.dir, "..", "..");
/** Code that reads the feed, where both rules hold. */
const FEED_FILE = "servers/mcp-server/src/sources/example.ts";
/** Other code, where only `no-hidden-capture` does. */
const OTHER_FILE = "packages/logger/src/example.ts";

/**
 * What the closure rules say about some code, through the project's own
 * `bunfig.toml`: one line per problem, the rule and the names it gives.
 */
async function lint({ code, file }: LintProps): Promise<string[]> {
  const run = Bun.spawn(
    [process.execPath, "lint", "--stdin", `--stdin-filename=${file}`, "--format=unix"],
    { cwd: ROOT, stdin: new Blob([code]), stdout: "pipe", stderr: "pipe" },
  );
  const output = await new Response(run.stdout).text();
  // 0 without a problem, 1 with one (of any rule); more means the linter itself failed.
  expect(await run.exited).toBeLessThanOrEqual(1);
  return output
    .split("\n")
    .filter((line) => line.includes("/closures/"))
    .map((line) => {
      const rule = /closures\/([\w-]+)/.exec(line)?.[1];
      const names = [...line.matchAll(/`(\w+)`/g)].map(([, name]) => name);
      return `${rule}: ${names.join(", ")}`;
    });
}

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

test.each([
  ["a timer", "setInterval(() => log(count), 1000);", ["no-hidden-capture: rows"]],
  [
    "a timer's function that has a name",
    "const tick = (): void => log(count); setInterval(tick, 1000);",
    ["no-hidden-capture: rows"],
  ],
  ["a listener", "process.on('SIGHUP', () => log(count));", ["no-hidden-capture: rows"]],
  ["a returned function", "return () => log(count);", ["no-hidden-capture: rows"]],
  [
    "a returned object's functions",
    "return { show: () => log(count) };",
    ["no-hidden-capture: rows"],
  ],
  ["a function kept in a list", "kept.push(() => log(count));", ["no-hidden-capture: rows"]],
  ["a function kept in a field", "holder.show = () => log(count);", ["no-hidden-capture: rows"]],
  [
    // JavaScriptCore keeps the scope even for a function that uses nothing of it.
    "a function that captures nothing",
    "setInterval(() => log(1), 1000); log(count);",
    ["no-hidden-capture: rows"],
  ],
])("no-hidden-capture refuses %s that holds a neighbour's rows", async (_name, keep, problems) => {
  const code = `
    const kept: (() => void)[] = [];
    const holder: { show?: () => void } = {};
    function log(count: number): void { kept.length = count; }
    export function report(rows: number[]): unknown {
      const total = (): number => rows.reduce((sum, row) => sum + row, 0);
      const count = total();
      ${keep}
      return holder;
    }`;
  expect(await lint({ code, file: OTHER_FILE })).toEqual(problems);
});

test.each([
  [
    "a kept function whose neighbours capture nothing",
    "export function report(rows: number[]): () => number { const count = rows.length; return () => count; }",
  ],
  [
    "variables it uses through another function, as stopOnSignal does",
    "export function stopOnSignal(server: { stop: () => void }, log: (text: string) => void): void { const stop = (signal: string): void => { log(signal); server.stop(); }; for (const signal of ['SIGTERM', 'SIGINT']) { process.once(signal, () => stop(signal)); } }",
  ],
  [
    "variables that another function of the same returned object uses",
    "export function counter(first: number, step: number): object { let count = first; return { add: () => { count += step; }, read: () => count }; }",
  ],
  [
    "a neighbour's variables in a block of their own",
    "export function report(rows: number[], count: number): () => number { { const big = [...rows]; big.sort((first, second) => big.length + first - second); } return () => count; }",
  ],
])("no-hidden-capture allows %s", async (_name, code) => {
  expect(await lint({ code, file: OTHER_FILE })).toEqual([]);
});
