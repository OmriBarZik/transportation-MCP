import { afterEach, expect, test } from "bun:test";
import { CHAT_URL, ChatApp, closeChats } from "./chat-app.ts";
import { CURLBUS_URL, Outside, STRIDE_URL } from "./outside.ts";
import { LIBRARY, LINE_10, LINE_22, MUSEUM, bus } from "./world.ts";
import type { TripLanguageCase } from "./trip.test.types.ts";

const MINUTE = 60_000;
const LIBRARY_BOARD = { tool: "show_stop_view", args: { stop_code: LIBRARY } } as const;

afterEach(closeChats);

/** The 9:00 bus of line 10, three minutes late: half way from the school to the museum, one stop from the library. */
function lateBus(): Outside {
  const outside = new Outside();
  outside.state.arrivals[LIBRARY] = [
    { line: LINE_10, eta: "09:15" },
    { line: LINE_22, eta: "09:26" },
  ];
  outside.state.buses = [bus({ line: LINE_10, start: "09:00", leftStop: 2, late: 3 })];
  return outside;
}

const LANGUAGES: TripLanguageCase[] = [
  {
    language: "en",
    row: /^North Terminal/,
    title: "North Terminal",
    shows: [
      "Dan · Left at 09:00",
      "Your stop Library 4 min scheduled for 09:12 expected at 09:15",
      "3 min late. Last seen near School.",
      "School 09:06 The bus is here 3 min late, updated just now Museum",
      "Last stop North Terminal scheduled for 09:30 expected at 09:33",
    ],
    back: "Back to the board",
    board: "next hour · live",
  },
  {
    language: "he",
    row: /^מסוף הצפון/,
    title: "מסוף הצפון",
    shows: [
      "דן · יצא ב־09:00",
      "התחנה שלך הספרייה 4 דק׳ מתוכנן ל־ 09:12 צפוי ב־ 09:15",
      "מאחר ב־3 דק׳. נראה לאחרונה ליד בית הספר.",
      "בית הספר 09:06 האוטובוס כאן מאחר ב־3 דק׳, עודכן עכשיו המוזאון",
      "תחנה אחרונה מסוף הצפון מתוכנן ל־ 09:30 צפוי ב־ 09:33",
    ],
    back: "חזרה ללוח",
    board: "השעה הקרובה · זמן אמת",
  },
];

test.each(LANGUAGES)(
  "trip in $language opens from its row, and leads back to it",
  async (words) => {
    const app = await ChatApp.open({
      outside: lateBus(),
      tool: "show_stop_view",
      args: { stop_code: LIBRARY, language: words.language },
    });
    await app.press({ name: words.row });
    await app.sees(words.shows[0]);
    const text = await app.text();
    expect(words.shows.filter((part) => !text.includes(part))).toEqual([]);
    await app.hasFocus(words.title);
    await app.press({ name: words.back });
    await app.sees(words.board);
    await app.hasFocus(words.row);
  },
);

test("trip opens from the keyboard", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: lateBus() });
  await app.evaluate(`frames[0].document.querySelector(".time-step.later").focus()`);
  await app.key("Tab");
  await app.hasFocus(/^North Terminal/);
  await app.key("Enter");
  await app.sees("Last seen near School.");
});

test("trip follows its bus every 30 seconds, and tells the model", async () => {
  const outside = lateBus();
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.press({ name: /^North Terminal/ });
  await app.sees("Last seen near School.");
  expect(await app.toldModel()).toContain("last seen near School (stop 50003), 3 minutes behind");
  // The bus leaves the museum, and loses another minute on the way.
  outside.state.buses = [bus({ line: LINE_10, start: "09:00", leftStop: 3, late: 4 })];
  await app.passTime(5 * MINUTE);
  await app.sees("4 min late. Last seen near Museum.");
  await app.sees("Your stop Library Now scheduled for 09:12 expected at 09:16");
  expect(await app.toldModel()).toContain("last seen near Museum (stop 50004), 4 minutes behind");
});

test("trip unfolds its stops, and another stop opens its own board", async () => {
  const outside = lateBus();
  outside.state.arrivals[MUSEUM] = [{ line: LINE_10, eta: "09:12" }];
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.press({ name: /^North Terminal/ });
  await app.press({ name: "2 stops passed" });
  await app.sees("South Terminal 09:00 Market/Oak 09:03");
  await app.press({ name: "Museum" });
  await app.sees("Museum 50004");
  await app.sees("1 min");
  await app.press({ name: "Back" });
  await app.sees("Last seen near School.");
});

test("tapping the reader's own stop on a trip goes back to its board", async () => {
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside: lateBus() });
  await app.press({ name: /^North Terminal/ });
  await app.press({ name: "Your stop Library" });
  await app.sees("next hour · live");
});

test("trip that doesn't load says so, and loads on another try", async () => {
  const outside = lateBus();
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  const repair = outside.breakDown({ url: CHAT_URL, status: 502 });
  await app.press({ name: /^North Terminal/ });
  await app.sees("Couldn't load this.");
  repair();
  await app.press({ name: "Try again" });
  await app.sees("Last seen near School.");
});

test("trip shows its timetable when Stride doesn't answer", async () => {
  const outside = lateBus();
  outside.breakDown({ url: STRIDE_URL, status: 500 });
  const app = await ChatApp.open({ ...LIBRARY_BOARD, outside });
  await app.press({ name: /^North Terminal/ });
  await app.sees("No recent position for this trip. Times are from the timetable.");
  expect(await app.text()).not.toContain("expected at");
});

test("trip of another day shows the timetable, and asks for nothing live", async () => {
  const outside = lateBus();
  const app = await ChatApp.open({
    outside,
    tool: "show_stop_view",
    args: { stop_code: LIBRARY, line: "10", date: "2026-12-17", from_time: "09:00", trips: 1 },
  });
  await app.press({ name: /^North Terminal/ });
  await app.sees("Hasn't left yet. Times are from the timetable until it leaves.");
  await app.sees("Leaves at 09:00");
  await app.passTime(2 * MINUTE);
  expect([...outside.askedOf(STRIDE_URL), ...outside.askedOf(CURLBUS_URL)]).toEqual([]);
});
