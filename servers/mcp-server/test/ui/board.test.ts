import { afterEach, expect, test } from "bun:test";
import { http } from "msw";
import { CHAT_URL, ChatApp, closeChats } from "./chat-app.ts";
import { CURLBUS_URL, FEED_URL, Outside, SITE_URL, STRIDE_URL } from "./outside.ts";
import { HARBOR, LIBRARY, LIGHTHOUSE, LINE_10, LINE_22, TODAY, bus } from "./world.ts";
import type { ArrivalProps } from "./world.types.ts";
import type { BoardLanguageCase } from "./board.test.types.ts";

const MINUTE = 60_000;
const LIBRARY_BOARD = { tool: "show_stop_view", args: { stop_code: LIBRARY } } as const;

afterEach(closeChats);

/** The outside world with these buses on their way to the library. */
function withArrivals(arrivals: ArrivalProps[]): Outside {
  const outside = new Outside();
  outside.state.arrivals[LIBRARY] = arrivals;
  return outside;
}

/** Three buses on their way to the library, on two lines. */
function busyMorning(): Outside {
  return withArrivals([
    { line: LINE_10, eta: "09:15" },
    { line: LINE_10, eta: "09:28" },
    { line: LINE_22, eta: "09:26" },
  ]);
}

/** The outside world with curlbus refusing us, as it does our server, so Stride answers. */
function withoutCurlbus(): Outside {
  const outside = new Outside();
  outside.breakDown({ url: CURLBUS_URL, status: 403 });
  return outside;
}

const LANGUAGES: BoardLanguageCase[] = [
  {
    language: "en",
    direction: "ltr",
    title: "Library",
    soonest: "10 North Terminal . Follow this trip Sample City 4 min minutes. 09:15, Up to date.",
    after: "22 Hospital . Follow this trip Sample City 15 min",
    now: "Now",
    hour: "10:00",
    timetable: "Today, 10:00–12:00",
    toNow: "Back to now",
  },
  {
    language: "he",
    direction: "rtl",
    title: "הספרייה",
    soonest: "10 מסוף הצפון . לעקוב אחרי הנסיעה עיר הדוגמה 4 דק׳ דקות. 09:15, מעודכן.",
    after: "22 בית החולים . לעקוב אחרי הנסיעה עיר הדוגמה 15 דק׳",
    now: "עכשיו",
    hour: "10:00",
    timetable: "היום, 10:00–12:00",
    toNow: "חזרה לעכשיו",
  },
];

test.each(LANGUAGES)(
  "board in $language shows the next buses, then the timetable",
  async (words) => {
    const app = await ChatApp.open({
      outside: busyMorning(),
      tool: "show_stop_view",
      args: { stop_code: LIBRARY, language: words.language },
      // The view goes by the language the model passes, not the app's.
      locale: words.language === "en" ? "he" : "en",
    });
    expect(await app.names("heading")).toEqual([words.title]);
    expect(await app.evaluate("frames[0].document.dir")).toBe(words.direction);
    await app.sees(words.soonest);
    await app.sees(words.after);
    await app.press({ name: words.now });
    await app.press({ name: words.hour });
    await app.sees(words.timetable);
    await app.press({ name: words.toNow });
    await app.sees(words.soonest);
  },
);

test("board fits a narrow phone", async () => {
  // closeChats fails any test whose view scrolls sideways.
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning(), width: 320 });
  await app.sees("4 min");
});

test("board loads its fonts from the website, and nothing else from outside", async () => {
  const outside = busyMorning();
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.waitUntil({
    what: "the fonts",
    check: async () =>
      (await app.evaluate(
        `[...frames[0].document.fonts].some((font) => font.family.includes("Miriam") && font.status === "loaded")`,
      )) === true,
  });
  const fromChrome = outside.asked.filter(
    (url) => !url.startsWith(CHAT_URL) && !url.startsWith(CURLBUS_URL) && url !== FEED_URL,
  );
  expect(fromChrome.filter((url) => !url.startsWith(`${SITE_URL}/assets/`))).toEqual([]);
});

test("board brings itself up to date every 30 seconds, and tells the model", async () => {
  const outside = withArrivals([{ line: LINE_10, eta: "09:15" }]);
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.sees("4 min");
  // The model has this result already.
  expect(await app.toldModel()).toBe("");
  outside.state.arrivals[LIBRARY] = [{ line: LINE_10, eta: "09:19" }];
  await app.passTime(29_000);
  await app.sees("4 min");
  await app.passTime(1000);
  await app.sees("8 min");
  expect(await app.toldModel()).toContain(
    "10 to North Terminal, Sample City in 8 min (09:19, live)",
  );
});

test("board stops after 15 minutes, until the reader asks again", async () => {
  const outside = withArrivals([{ line: LINE_10, eta: "09:59" }]);
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.passTime(14 * MINUTE);
  await app.sees("34 min");
  expect(await app.text()).not.toContain("stopped updating");
  await app.passTime(MINUTE);
  await app.sees("The board stopped updating after 15 minutes.");
  const asked = outside.askedOf(CURLBUS_URL).length;
  await app.passTime(5 * MINUTE);
  expect(outside.askedOf(CURLBUS_URL)).toHaveLength(asked);
  await app.press({ name: "Refresh the board" });
  await app.sees("28 min");
  await app.passTime(MINUTE);
  await app.sees("27 min");
});

test("board keeps its last times when an update fails, and tries again later each time", async () => {
  const outside = withArrivals([{ line: LINE_10, eta: "09:19" }]);
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  const repair = outside.breakDown({ url: CHAT_URL, status: 502 });
  await app.passTime(30_000);
  await app.sees("The last update failed; trying again.");
  await app.sees("8 min");
  repair();
  await app.passTime(59_000);
  await app.sees("The last update failed; trying again.");
  await app.passTime(1000);
  await app.sees("7 min");
  expect(await app.text()).not.toContain("failed");
});

test("board of one line shows its next trips, and all lines again", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning() });
  await app.press({ name: "All lines" });
  await app.press({ name: "22" });
  await app.sees("Now Line 22");
  await app.sees(/15 min .* 09:46 .* 10:06 .* 10:26 .* 10:46/);
  expect(await app.text()).not.toContain("North Terminal");
  expect(await app.toldModel()).toContain("line 22");
  await app.press({ name: "Line 22" });
  await app.press({ name: "All lines" });
  await app.sees("North Terminal");
});

test("board says it's loading while the server is slow, and keeps what it shows", async () => {
  const outside = busyMorning();
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  const slow = Promise.withResolvers<undefined>();
  outside.use(http.get(`${CURLBUS_URL}/stops/:code`, async () => await slow.promise));
  await app.press({ name: "All lines" });
  await app.press({ name: "22" });
  await app.sees("Loading…");
  await app.sees("North Terminal");
  slow.resolve(undefined);
  await app.sees("Now Line 22");
  expect(await app.text()).not.toContain("Loading…");
});

test("board says so when a change doesn't load, and works again after", async () => {
  const outside = busyMorning();
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  const repair = outside.breakDown({ url: CHAT_URL, status: 502 });
  await app.press({ name: "Now" });
  await app.press({ name: "11:00" });
  await app.sees("Couldn't load that. You can try again.");
  await app.sees("4 min");
  repair();
  // The hours stay open, so the same one can be pressed again.
  await app.press({ name: "11:00" });
  await app.sees("Today, 11:00–13:00");
  expect(await app.text()).not.toContain("Couldn't load");
});

test("empty board says when the next bus is, and shows it", async () => {
  const app = await ChatApp.open({
    outside: new Outside(),
    tool: "show_stop_view",
    args: { stop_code: HARBOR },
  });
  await app.sees("No trips in the next hour. The next one by the timetable: 14:00.");
  await app.press({ name: "Show from 14:00" });
  await app.sees(/Today, 14:00–16:00 .* 30 North Terminal/);
});

test("board without curlbus estimates from where Stride last saw each bus", async () => {
  const outside = withoutCurlbus();
  outside.state.buses = [bus({ line: LINE_10, start: "09:00", leftStop: 2, late: 3 })];
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  // Planned at 09:12, three minutes late: the planned time is struck through.
  await app.sees("scheduled for 09:12 expected at 09:15");
  await app.sees("A few minutes old, estimated");
});

test("board falls back to the timetable while Stride is behind", async () => {
  const outside = withoutCurlbus();
  outside.state.buses = [bus({ line: LINE_10, start: "08:45", leftStop: 3, late: 1 })];
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.sees("Live data is 15 min behind. Showing the timetable.");
  await app.sees("09:12, Timetable only");
});

test("board falls back to the timetable while nothing answers, until it does", async () => {
  const outside = withoutCurlbus();
  outside.state.buses = [bus({ line: LINE_10, start: "09:00", leftStop: 2, late: 3 })];
  const repair = outside.breakDown({ url: STRIDE_URL, status: 500 });
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.sees("No live data right now. Showing the timetable.");
  await app.sees("09:12, Timetable only");
  repair();
  await app.press({ name: "Try now" });
  await app.sees("expected at 09:15");
});

test("board to a stop lists only what goes there, and when it arrives", async () => {
  const app = await ChatApp.open({
    outside: busyMorning(),
    tool: "show_stop_view",
    args: { stop_code: LIBRARY, to_stop: LIGHTHOUSE },
  });
  await app.sees("50005 · to Lighthouse");
  await app.sees("Gets there at 09:27");
  expect(await app.text()).not.toContain("Hospital");
});

test("long timetable opens and closes, and the frame with it", async () => {
  const app = await ChatApp.open({
    outside: new Outside(),
    tool: "show_stop_view",
    args: { stop_code: LIBRARY, date: TODAY, from_time: "10:00" },
  });
  const folded = await app.frameHeight();
  await app.press({ name: "Show all (14)" });
  await app.sees("Show fewer");
  expect(await app.frameHeight()).toBeGreaterThan(folded);
  await app.press({ name: "Show fewer" });
  await app.sees("Show all (14)");
  expect(await app.frameHeight()).toBe(folded);
});

test("board shows neither the days nor the lines until they are asked for, and one at a time", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning() });
  expect(await app.names("button")).not.toContain("Tomorrow");
  await app.press({ name: "Now" });
  expect(await app.names("button")).toContain("Tomorrow");
  await app.press({ name: "All lines" });
  const names = await app.names("button");
  expect(names).toContain("22");
  expect(names).not.toContain("Tomorrow");
});

test("board keeps its hours open while it brings itself up to date", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning() });
  await app.press({ name: "Now" });
  await app.press({ name: "Tomorrow" });
  await app.passTime(30_000);
  await app.press({ name: "07:00" });
  await app.sees("Tomorrow, 07:00–09:00");
});

test("board offers the hours to come today, and all of another day's", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning() });
  await app.press({ name: "Now" });
  const today = await app.names("button");
  expect(today).toContain("10:00");
  expect(today).not.toContain("09:00");
  await app.press({ name: "Tomorrow" });
  expect(await app.names("button")).toContain("00:00");
});

test("board's time can be picked when a line has no trips", async () => {
  const app = await ChatApp.open({
    outside: new Outside(),
    tool: "show_stop_view",
    args: { stop_code: HARBOR, line: "30", date: TODAY, from_time: "02:00" },
  });
  await app.sees("No line 30 trips between 02:00 and 04:00.");
  await app.press({ name: "Today, 02:00–04:00" });
  await app.press({ name: "14:00" });
  await app.sees(/Today, 14:00–16:00 .* 30 North Terminal/);
});

test("timetable goes on to what leaves after it", async () => {
  const app = await ChatApp.open({
    outside: new Outside(),
    tool: "show_stop_view",
    args: { stop_code: HARBOR, date: TODAY, from_time: "14:00" },
  });
  await app.press({ name: "More, from 16:00" });
  await app.sees("Today, 16:00–18:00");
});

test("board puts the focus back on the button that opened the lines", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: busyMorning() });
  await app.press({ name: "All lines" });
  await app.press({ name: "22" });
  await app.sees("Now Line 22");
  expect(await app.evaluate("frames[0].document.activeElement.textContent")).toBe("Line 22");
});

test("board opened with an unknown stop says what is wrong", async () => {
  const app = await ChatApp.open({
    outside: new Outside(),
    tool: "show_stop_view",
    args: { stop_code: "99999" },
  });
  await app.sees("99999");
});
