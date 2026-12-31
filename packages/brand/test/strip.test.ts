import { expect, test } from "bun:test";
import { MINUTE_CSS, stripMarks } from "../src/index.ts";

test("strip draws the quarters, then the timetable, then the vehicles over both", () => {
  expect(stripMarks({ planned: [2, 30], live: [5] })).toEqual([
    { kind: "quarter", minute: 15 },
    { kind: "quarter", minute: 30 },
    { kind: "quarter", minute: 45 },
    { kind: "printed", minute: 2 },
    { kind: "printed", minute: 30 },
    { kind: "hole", minute: 5 },
  ]);
});

test("strip has a class for every minute of the hour, both ends included", () => {
  expect(MINUTE_CSS.match(/\.m\d+ /g)).toHaveLength(61);
  expect(MINUTE_CSS).toContain(".m60 { --m: 60; }");
});
