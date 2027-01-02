import { afterEach, expect, test } from "bun:test";
import { HttpResponse, http } from "msw";
import { ChatApp, closeChats } from "./chat-app.ts";
import { Outside, STRIDE_URL, TILES_URL } from "./outside.ts";
import { LINE_10, LIBRARY, TAXI_16, bus } from "./world.ts";
import type { MapLanguageCase, TaxiLanguageCase } from "./line-map.test.types.ts";

const LINE_MAP = { tool: "show_line_map", args: { line_ref: LINE_10.ref } } as const;

afterEach(closeChats);

/** Line 10 with two buses on the road: the 8:45 past the hospital, and the 9:00 past the school. */
function twoBuses(): Outside {
  const outside = new Outside();
  outside.state.buses = [
    bus({ line: LINE_10, start: "08:45", leftStop: 6, late: 5 }),
    bus({ line: LINE_10, start: "09:00", leftStop: 2, late: 3 }),
  ];
  return outside;
}

const LANGUAGES: MapLanguageCase[] = [
  {
    language: "en",
    title: "North Terminal",
    shows: [
      "Dan · 2 buses on the way · 11 stops",
      "School 6 min Bus: 3 min late, updated 1 min ago",
      "Hospital 18 min Bus: 5 min late, updated 2 min ago",
    ],
    map: "Map of the line with 11 stops. The list under it says what it shows.",
  },
  {
    language: "he",
    title: "מסוף הצפון",
    shows: [
      "דן · 2 אוטובוסים בדרך · 11 תחנות",
      "בית הספר 6 דק׳ אוטובוס: מאחר ב־3 דק׳, עודכן לפני דקה",
      "בית החולים 18 דק׳ אוטובוס: מאחר ב־5 דק׳, עודכן לפני 2 דק׳",
    ],
    map: "מפת הקו עם 11 תחנות. הרשימה שמתחת אומרת מה שיש בה.",
  },
];

test.each(LANGUAGES)("line map in $language shows the line's stops and buses", async (words) => {
  const app = await ChatApp.open({
    outside: twoBuses(),
    tool: "show_line_map",
    args: { line_ref: LINE_10.ref, language: words.language },
  });
  await app.sees(words.shows[0]);
  const text = await app.text();
  expect(words.shows.filter((part) => !text.includes(part))).toEqual([]);
  expect(await app.names("heading")).toEqual([words.title]);
  expect(await app.names("image")).toEqual([words.map]);
});

const TAXIS: TaxiLanguageCase[] = [
  {
    language: "en",
    about: "אודליה מוניות בעמ · 1 taxi on the way · 2 stops",
    row: "Share taxi: 9 min late, updated 1 min ago",
    here: "The taxi is here 9 min late, updated just now",
  },
  {
    language: "he",
    about: "אודליה מוניות בעמ · מונית אחת בדרך · 2 תחנות",
    row: "מונית שירות: מאחר ב־9 דק׳, עודכן לפני דקה",
    here: "המונית כאן מאחר ב־9 דק׳, עודכן עכשיו",
  },
];

test.each(TAXIS)(
  "share taxi in $language is called a taxi on its line and its trip",
  async (words) => {
    const outside = new Outside();
    outside.state.buses = [bus({ line: TAXI_16, start: "09:00", leftStop: 0, late: 9 })];
    const app = await ChatApp.open({
      outside,
      tool: "show_line_map",
      args: { line_ref: TAXI_16.ref, language: words.language },
    });
    await app.sees(words.about);
    await app.sees(words.row);
    await app.press({ name: new RegExp(words.row) });
    await app.sees(words.here);
  },
);

test("tapping a bus on the map opens its trip, and Back leads to the map", async () => {
  const app = await ChatApp.open({ ...LINE_MAP, outside: twoBuses() });
  await app.pressShape({ selector: "rect", index: 1 });
  await app.sees("Near School 3 min late, updated 1 min ago");
  await app.press({ name: "Open the trip" });
  await app.sees("Left at 09:00");
  await app.sees("3 min late. Last seen near School.");
  await app.press({ name: "Back to the map" });
  await app.sees("2 buses on the way");
});

test("tapping a stop on the map opens its board", async () => {
  const outside = twoBuses();
  outside.state.arrivals[LIBRARY] = [{ line: LINE_10, eta: "09:15" }];
  const app = await ChatApp.open({ ...LINE_MAP, outside });
  await app.pressShape({ selector: "circle", index: 4 });
  await app.sees("Library 12 min from the first stop");
  await app.press({ name: "Open the stop" });
  await app.sees("Library 50005");
  await app.sees("4 min");
});

test("line map follows its buses every 30 seconds", async () => {
  const outside = twoBuses();
  const app = await ChatApp.open({ ...LINE_MAP, outside });
  await app.sees("2 buses on the way");
  outside.state.buses = [bus({ line: LINE_10, start: "09:00", leftStop: 3, late: 3 })];
  await app.passTime(3 * 60_000);
  await app.sees("Museum 9 min Bus: 3 min late, updated 1 min ago");
  expect(await app.toldModel()).toContain("the 09:00 run near Museum, 3 min late");
});

test("line map keeps its line without OpenStreetMap, and drops the credit", async () => {
  const outside = twoBuses();
  outside.use(http.get(`${TILES_URL}/*`, () => HttpResponse.error()));
  const app = await ChatApp.open({ ...LINE_MAP, outside });
  await app.waitUntil({
    what: "the credit to go",
    check: async () => !(await app.text()).includes("© OpenStreetMap contributors"),
  });
  await app.pressShape({ selector: "rect", index: 1 });
  await app.sees("Near School");
});

test("line map draws OpenStreetMap's tiles and credits it, and a link opens in the app", async () => {
  const outside = twoBuses();
  const app = await ChatApp.open({ ...LINE_MAP, outside });
  await app.sees("© OpenStreetMap contributors");
  expect(outside.askedOf(TILES_URL).length).toBeGreaterThan(0);
  await app.press({ role: "link", name: "© OpenStreetMap contributors" });
  await app.waitUntil({
    what: "the link",
    check: async () => (await app.openedLinks()).length > 0,
  });
  expect(await app.openedLinks()).toEqual(["https://www.openstreetmap.org/copyright"]);
});

test("line map without live positions still shows the stops", async () => {
  const outside = twoBuses();
  outside.breakDown({ url: STRIDE_URL, status: 500 });
  const app = await ChatApp.open({ ...LINE_MAP, outside });
  await app.sees("No live positions for this line right now.");
  await app.sees("South Terminal 0 min Market/Oak 3 min");
});
