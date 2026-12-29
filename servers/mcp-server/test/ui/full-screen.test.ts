import { afterEach, expect, test } from "bun:test";
import { ChatApp, closeChats } from "./chat-app.ts";
import { CURLBUS_URL, Outside } from "./outside.ts";
import { LIBRARY, LINE_10, LINE_22, bus } from "./world.ts";
import type { FullScreenLanguageCase } from "./full-screen.test.types.ts";

const MINUTE = 60_000;
const LIBRARY_BOARD = { tool: "show_stop_view", args: { stop_code: LIBRARY } } as const;

afterEach(closeChats);

/** Three buses on their way to the library, not in the order they come. */
function busyMorning(): Outside {
  const outside = new Outside();
  outside.state.arrivals[LIBRARY] = [
    { line: LINE_10, eta: "09:28" },
    { line: LINE_22, eta: "09:26" },
    { line: LINE_10, eta: "09:15" },
  ];
  outside.state.buses = [bus({ line: LINE_10, start: "09:00", leftStop: 2, late: 3 })];
  return outside;
}

const LANGUAGES: FullScreenLanguageCase[] = [
  {
    language: "en",
    open: "Full screen",
    leave: "Leave full screen",
    rows: [
      "Bus, Line 10 North Terminal 4 min",
      "Bus, Line 22 Hospital 15 min",
      "Bus, Line 10 North Terminal 17 min",
    ],
    stopped: "The board stopped updating after 60 minutes.",
    refresh: "Refresh the board",
  },
  {
    language: "he",
    open: "מסך מלא",
    leave: "לצאת ממסך מלא",
    rows: [
      "אוטובוס, קו 10 מסוף הצפון 4 דק׳",
      "אוטובוס, קו 22 בית החולים 15 דק׳",
      "אוטובוס, קו 10 מסוף הצפון 17 דק׳",
    ],
    stopped: "הלוח הפסיק להתעדכן אחרי 60 דקות.",
    refresh: "לרענן את הלוח",
  },
];

test.each(LANGUAGES)("full screen in $language lists the buses by time", async (words) => {
  const app = await ChatApp.open({
    outside: busyMorning(),
    tool: "show_stop_view",
    args: { stop_code: LIBRARY, language: words.language },
  });
  await app.press({ name: words.open });
  await app.waitUntil({
    what: "the full screen",
    check: async () => (await app.names("button")).includes(words.leave),
  });
  expect(await app.names("button")).toEqual([words.leave, ...words.rows]);
  await app.hasFocus(words.leave);
  await app.press({ name: words.leave });
  await app.waitUntil({
    what: "the board",
    check: async () => (await app.names("button")).includes(words.open),
  });
});

test("Escape leaves the full screen", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning() });
  await app.press({ name: "Full screen" });
  await app.sees("Updates every 30 seconds. 09:11");
  await app.key("Escape");
  await app.sees("next hour · live");
});

test("full screen opens a trip, and Back leads to it", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning() });
  await app.press({ name: "Full screen" });
  await app.press({ name: "Bus, Line 10 North Terminal 4 min" });
  await app.sees("Last seen near School.");
  await app.press({ name: "Back to the board" });
  await app.sees("Updates every 30 seconds. 09:11");
});

test("full screen keeps its clock and its times going for an hour", async () => {
  const outside = busyMorning();
  outside.state.arrivals[LIBRARY] = [{ line: LINE_10, eta: "10:27" }];
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.press({ name: "Full screen" });
  await app.sees("Updates every 30 seconds. 09:11");
  await app.passTime(20 * MINUTE);
  await app.sees("Updates every 30 seconds. 09:31");
  await app.sees("56 min");
  await app.passTime(41 * MINUTE);
  await app.sees("The board stopped updating after 60 minutes.");
  const asked = outside.askedOf(CURLBUS_URL).length;
  await app.passTime(2 * MINUTE);
  expect(outside.askedOf(CURLBUS_URL)).toHaveLength(asked);
});

test.each(LANGUAGES)("full screen in $language says how long it updated", async (words) => {
  const outside = busyMorning();
  outside.state.arrivals[LIBRARY] = [{ line: LINE_10, eta: "10:27" }];
  const app = await ChatApp.open({
    outside,
    tool: "show_stop_view",
    args: { stop_code: LIBRARY, language: words.language },
  });
  await app.press({ name: words.open });
  await app.hasFocus(words.leave);
  await app.passTime(59 * MINUTE);
  expect(await app.names("button")).not.toContain(words.refresh);
  await app.passTime(MINUTE);
  await app.sees(words.stopped);
  // The small board that comes back is the same one, so it says the same.
  await app.press({ name: words.leave });
  await app.hasFocus(words.open);
  await app.sees(words.stopped);
});

test("full screen shows only the rows that fit", async () => {
  const outside = busyMorning();
  outside.state.arrivals[LIBRARY] = Array.from({ length: 4 }, (_unused, index) => [
    { line: LINE_10, eta: `09:${20 + index}` },
    { line: LINE_22, eta: `09:${30 + index}` },
  ]).flat();
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside, width: 700, height: 600 });
  await app.press({ name: "Full screen" });
  await app.sees("Updates every 30 seconds.");
  expect(
    await app.evaluate("frames[0].document.documentElement.scrollHeight <= frames[0].innerHeight"),
  ).toBe(true);
  await app.sees("9 min");
});

test("board has no full screen button in an app that has no full screen", async () => {
  const app = await ChatApp.open({
    ...LIBRARY_BOARD,
    outside: busyMorning(),
    displayModes: ["inline"],
  });
  await app.sees("4 min");
  expect(await app.names("button")).not.toContain("Full screen");
});
