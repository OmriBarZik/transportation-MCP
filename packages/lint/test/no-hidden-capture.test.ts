import { expect, test } from "bun:test";
import { OTHER_FILE, lint } from "./lint.ts";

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
