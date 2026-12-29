import { expect, test } from "bun:test";
import { scaleHtml, scaleLabels } from "../src/index.ts";

test("scale stands its labels over their minutes, from now to the hour's end", () => {
  expect(scaleLabels({ now: "now", hour: "1 hour" })).toEqual([
    { text: "now", minute: 0 },
    { text: "15", minute: 15 },
    { text: "30", minute: 30 },
    { text: "45", minute: 45 },
    { text: "1 hour", minute: 60 },
  ]);
});

test("scale from the server is already drawn, and its words can't become HTML", () => {
  const html = scaleHtml({ now: "now", hour: "<b>" });
  expect(html).toStartWith('<transit-scale aria-hidden="true"><span class="m0">now</span>');
  expect(html).toEndWith('<span class="m60">&lt;b&gt;</span></transit-scale>');
  expect(html).not.toContain("style=");
});
