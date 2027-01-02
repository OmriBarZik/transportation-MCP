import { afterEach, expect, test } from "bun:test";
import { CHAT_URL, ChatApp, closeChats } from "./chat-app.ts";
import { Outside, STRIDE_URL } from "./outside.ts";
import { HARBOR, HOSPITAL, LIBRARY, LIGHTHOUSE, LINE_10, LINE_22, MUSEUM, bus } from "./world.ts";
import type { RoutesLanguageCase } from "./routes.test.types.ts";

const MINUTE = 60_000;
const ENDS = { from: "Library Square", to: "Lighthouse" };
const PICK = { way: 1, reason: "You wanted to be there first." };
/** With a change at the hospital, and then without one but later. */
const WITH_CHANGE = {
  legs: [
    { from_stop: LIBRARY, to_stop: HOSPITAL, line: LINE_22.number },
    { from_stop: HOSPITAL, to_stop: LIGHTHOUSE, line: LINE_10.number },
    { walk_minutes: 2 },
  ],
};
const DIRECT = {
  legs: [{ walk_minutes: 3 }, { from_stop: LIBRARY, to_stop: LIGHTHOUSE, line: LINE_10.number }],
};
const TWO_WAYS = {
  tool: "show_routes",
  args: { ...ENDS, pick: PICK, ways: [WITH_CHANGE, DIRECT] },
} as const;
const ONE_WAY = { tool: "show_routes", args: { ...ENDS, ways: [WITH_CHANGE] } } as const;

afterEach(closeChats);

/** The 9:00 bus of line 22, late enough that the change at the hospital has no time to spare. */
function lateBus(): Outside {
  const outside = new Outside();
  outside.state.buses = [bus({ line: LINE_22, start: "09:00", leftStop: 0, late: 6 })];
  return outside;
}

/** The same bus a minute later still, so the change is missed. */
function losesAMinute(outside: Outside): void {
  outside.state.buses = [bus({ line: LINE_22, start: "09:00", leftStop: 1, late: 7 })];
}

const LANGUAGES: RoutesLanguageCase[] = [
  {
    language: "en",
    ends: ENDS,
    reason: PICK.reason,
    title: "To Lighthouse",
    cards: [
      "From Library Square",
      "The assistant's pick Leave 09:12 , Arrive 09:26 14 min",
      "1 change · 2 min walk Arrives first Tight change at Hospital: under a minute to spare You wanted to be there first.",
      "Leave 09:24 , Arrive 09:39 15 min",
      "No changes · 3 min walk Fewest changes Then: 09:39, 09:54",
      "Live where there is data. A vehicle that hasn't left yet shows its timetable time. Updates every 30 seconds.",
      "The assistant chose the routes. The times come from the timetable and the vehicles.",
    ],
    card: "Leave 09:12 , Arrive 09:26",
    parts: [
      "Leave Library Square Leave 09:12 , Arrive 09:26 14 min · 1 change · 2 min walk Tight change Leave in 1 min",
      "Library scheduled for 09:06 expected at 09:12",
      "Line 22 to Hospital 2 stops, 6 min 6 min late",
      "Hospital scheduled for 09:12 expected at 09:18",
      "Change: 0 min, same stop Tight change at Hospital: under a minute to spare",
      "Hospital 09:18 Line 10 to North Terminal 2 stops, 6 min Timetable only",
      "Lighthouse 09:24 2 min walk The assistant's pick: You wanted to be there first.",
    ],
    back: "All routes",
  },
  {
    language: "he",
    ends: { from: "כיכר הספרייה", to: "המגדלור" },
    reason: "רצית להגיע ראשון.",
    title: "אל המגדלור",
    cards: [
      "מכיכר הספרייה",
      "ההמלצה של העוזר יציאה 09:12 , הגעה 09:26 14 דק׳",
      "החלפה אחת · 2 דק׳ הליכה מגיע ראשון החלפה צפופה בבית החולים: פחות מדקה מעבר להליכה רצית להגיע ראשון.",
      "יציאה 09:24 , הגעה 09:39 15 דק׳",
      "בלי החלפות · 3 דק׳ הליכה הכי מעט החלפות אחר כך: 09:39, 09:54",
      "זמן אמת איפה שיש. רכב שעוד לא יצא מופיע לפי הלוח. מתעדכן כל 30 שניות.",
      "העוזר בחר את הדרכים. הזמנים מגיעים מהלוח ומהרכבים עצמם.",
    ],
    card: "יציאה 09:12 , הגעה 09:26",
    parts: [
      "יוצאים מכיכר הספרייה יציאה 09:12 , הגעה 09:26 14 דק׳ · החלפה אחת · 2 דק׳ הליכה החלפה צפופה יוצאים בעוד 1 דק׳",
      "הספרייה מתוכנן ל־ 09:06 צפוי ב־ 09:12",
      "קו 22 אל בית החולים 2 תחנות, 6 דק׳ מאחר ב־6 דק׳",
      "החלפה: 0 דק׳, באותה תחנה",
      "בית החולים 09:18 קו 10 אל מסוף הצפון 2 תחנות, 6 דק׳ לפי לוח הזמנים",
      "המגדלור 09:24 2 דק׳ הליכה ההמלצה של העוזר: רצית להגיע ראשון.",
    ],
    back: "לכל המסלולים",
  },
];

test.each(LANGUAGES)("routes in $language compare the ways, and open one", async (words) => {
  const app = await ChatApp.open({
    outside: lateBus(),
    tool: "show_routes",
    args: {
      ...words.ends,
      pick: { way: 1, reason: words.reason },
      ways: [WITH_CHANGE, DIRECT],
      language: words.language,
    },
  });
  expect(await app.names("heading")).toEqual([words.title]);
  const cards = await app.text();
  expect(words.cards.filter((part) => !cards.includes(part))).toEqual([]);
  await app.press({ name: words.card });
  await app.sees(words.back);
  await app.hasFocus(words.title);
  const page = await app.text();
  expect(words.parts.filter((part) => !page.includes(part))).toEqual([]);
  await app.press({ name: words.back });
  await app.sees(words.cards[1]);
  await app.hasFocus(words.card);
});

test("routes put the pick first, whatever its number", async () => {
  const app = await ChatApp.open({
    outside: lateBus(),
    tool: "show_routes",
    args: { ...ENDS, pick: { way: 2 }, ways: [WITH_CHANGE, DIRECT] },
  });
  await app.sees(/The assistant's pick Leave 09:24 .* Leave 09:12/);
});

test.each([TWO_WAYS, ONE_WAY])("routes fit a narrow phone: $args.ways.length", async (shown) => {
  // closeChats fails any test whose view scrolls sideways.
  const app = await ChatApp.open({ ...shown, outside: lateBus(), width: 320 });
  await app.sees("To Lighthouse");
});

test("routes say what changed when the pick misses its change, and tell the model", async () => {
  const outside = lateBus();
  const app = await ChatApp.open({ ...TWO_WAYS, outside });
  await app.sees("Tight change at Hospital");
  expect(await app.text()).not.toContain("What changed");
  expect(await app.toldModel()).toBe("");
  losesAMinute(outside);
  // The server asks for a line's vehicles again after a minute.
  await app.passTime(1.5 * MINUTE);
  await app.sees(
    "What changed. The change at Hospital is missed, so you arrive at 09:41, not 09:26. The route by line 10 now arrives first, at 09:39.",
  );
  await app.sees("the 09:18 leaves before you get there. Next at 09:33");
  // The pick is the assistant's: it stays, whatever happens on the road.
  await app.sees(/The assistant's pick Leave 09:13 .* Leave 09:24/);
  expect(await app.toldModel()).toContain("way 1 (your pick) leaves 09:13, arrives 09:41");
});

test("an open route stays on its departure after it left, until the reader picks another", async () => {
  const outside = lateBus();
  const app = await ChatApp.open({ ...TWO_WAYS, outside });
  await app.press({ name: "Leave 09:12 , Arrive 09:26" });
  await app.sees("Leave in 1 min");
  outside.state.buses = [bus({ line: LINE_22, start: "09:00", leftStop: 2, late: 6 })];
  await app.passTime(4 * MINUTE);
  await app.sees("Leave 09:12 , Arrive 09:26");
  await app.sees("There in 11 min");
  expect(await app.toldModel()).toContain("The user opened way 1 of the routes you planned");
  await app.press({ name: "09:26" });
  await app.sees("Leave 09:26 , Arrive 09:41");
  await app.sees("Leave in 11 min");
  // Over the cards again, the way shows its next departure, not one that is gone.
  await app.press({ name: "All routes" });
  await app.sees("The assistant's pick Leave 09:26");
});

test("a route's ride opens its trip, and its stop a board, and both lead back", async () => {
  const outside = lateBus();
  outside.state.arrivals[LIBRARY] = [{ line: LINE_10, eta: "09:15" }];
  const app = await ChatApp.open({ ...TWO_WAYS, outside });
  await app.press({ name: "Leave 09:12 , Arrive 09:26" });
  await app.press({ name: /^Line 22 to Hospital/ });
  await app.sees("6 min late. Last seen near School.");
  await app.sees("Your stop Library");
  await app.press({ name: "Back to the route" });
  await app.hasFocus(/^Line 22 to Hospital/);
  // Coming back asks for fresh times, and they are drawn when they come.
  await app.passTime(1000);
  await app.press({ name: "Library" });
  await app.sees("Library 50005");
  await app.sees("4 min");
  await app.press({ name: "Back to the route" });
  await app.sees("Change: 0 min, same stop");
});

test("one way alone is its own page, with no way back", async () => {
  const app = await ChatApp.open({ ...ONE_WAY, outside: lateBus() });
  await app.sees("Line 22 to Hospital");
  const text = await app.text();
  expect(text).toContain("Leave in 1 min");
  expect(text).not.toContain("All routes");
  expect(text).not.toContain("The assistant's pick");
});

test("routes work from the keyboard", async () => {
  const app = await ChatApp.open({ ...TWO_WAYS, outside: lateBus() });
  await app.key("Tab");
  await app.hasFocus("Leave 09:12 , Arrive 09:26");
  await app.key("Enter");
  await app.sees("Change: 0 min, same stop");
});

test("routes say so when the live data doesn't come, and bring it in when it does", async () => {
  const outside = lateBus();
  const repair = outside.breakDown({ url: STRIDE_URL, status: 500 });
  const app = await ChatApp.open({ ...TWO_WAYS, outside });
  await app.sees("No live data right now.");
  await app.sees("Leave 09:26 , Arrive 09:41");
  repair();
  // The server leaves a source that failed alone for a while.
  await app.passTime(2 * MINUTE);
  await app.sees("Live where there is data.");
});

test("routes keep their times when an update fails, and try again", async () => {
  const outside = lateBus();
  const app = await ChatApp.open({ ...TWO_WAYS, outside });
  const repair = outside.breakDown({ url: CHAT_URL, status: 502 });
  await app.passTime(30_000);
  await app.sees("The last update failed; trying again.");
  await app.sees("Leave 09:12");
  repair();
  await app.passTime(MINUTE);
  expect(await app.text()).not.toContain("The last update failed");
});

test("routes of another hour show the timetable, and leave out a way with no departure", async () => {
  const outside = new Outside();
  const app = await ChatApp.open({
    outside,
    tool: "show_routes",
    args: {
      ...ENDS,
      pick: PICK,
      depart_after: "18:00",
      ways: [
        { legs: [{ from_stop: LIBRARY, to_stop: LIGHTHOUSE }] },
        { legs: [{ from_stop: MUSEUM, to_stop: HARBOR }] },
      ],
    },
  });
  await app.sees("Leave 18:12 , Arrive 18:24");
  await app.sees("1 more route has no departures in the next day.");
  await app.sees("Timetable. These are the planned times.");
  const asked = outside.askedOf(CHAT_URL).length;
  await app.passTime(2 * MINUTE);
  expect(outside.askedOf(CHAT_URL)).toHaveLength(asked);
});
