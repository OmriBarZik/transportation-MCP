import { expect, test } from "bun:test";
import { OTHER_FILE, lint } from "./lint.ts";

const LOOP = "export const kept = [1].map((count) => count);";

test.each([
  ["no reason", "// eslint-disable-next-line transit/no-closure-per-row"],
  ["an empty reason", "// eslint-disable-next-line transit/no-closure-per-row -- "],
  ["no reason, for the whole file", "/* eslint-disable curly, transit/no-hidden-capture */"],
  ["no rule and no reason", "// eslint-disable-next-line"],
])("say-why refuses an exception with %s", async (_name, comment) => {
  const said = await lint({ code: `${comment}\n${LOOP}\n`, file: OTHER_FILE });
  expect(said.map((problem) => problem.split(":")[0])).toEqual(["say-why"]);
});

test.each([
  [
    "an exception with a reason",
    "// eslint-disable-next-line transit/no-closure-per-row -- once a day",
  ],
  ["a comment about the linter", "// eslint-disable comments need a reason."],
  ["an exception to a rule that isn't ours", "// eslint-disable-next-line no-console"],
])("say-why allows %s", async (_name, comment) => {
  expect(await lint({ code: `${comment}\n${LOOP}\n`, file: OTHER_FILE })).toEqual([]);
});
