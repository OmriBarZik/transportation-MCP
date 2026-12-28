import { source as axeSource } from "axe-core";
import { type } from "arktype";
import { createLogger } from "@transit/logger";
import { transitViewHtml } from "../src/ui/view.ts";
import type {
  CheckFlowProps,
  CheckResizeProps,
  CheckVisitProps,
  Tapped,
  ViewPageProps,
  Visit,
} from "./a11y.types.ts";

/** WCAG 2.2 up to AA, and axe's own good practices: the same rules as the website. */
const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
/** Tool results the view draws: live and planned boards and a line (test/fixtures/views). */
const FIXTURES = [
  "stop-live",
  "stop-live-trips",
  "stop-live-to-stop",
  "stop-live-behind",
  "stop-live-unavailable",
  "stop-live-partly",
  "stop-live-line-trips",
  "stop-live-empty",
  "stop-live-no-live-times",
  "stop-planned-empty",
  "stop-planned-trips",
  "stop-planned-rail",
  "stop-planned-many-lines",
  "stop-planned-bus",
  "line-stops",
  "line-live",
];
/** Pages a reader opens by tapping: the board, what to tap in order, and the trip the server answers with. */
const TAPPED: Tapped[] = [
  { fixture: "stop-live-trips", taps: [".open-trip"], trip: "trip-live" },
  { fixture: "stop-live-trips", taps: [".open-trip", ".run + .actions .more"], trip: "trip-live" },
  { fixture: "stop-planned-bus", taps: [".open-trip"], trip: "trip-planned" },
  { fixture: "stop-live-trips", taps: [".open-trip", '[data-opens="line"]'], trip: "trip-live" },
  { fixture: "line-live", taps: [".rides"], trip: "trip-live" },
  { fixture: "stop-live-trips", taps: [".full"], trip: "trip-live" },
  { fixture: "stop-live-behind", taps: [".full"], trip: "none" },
  { fixture: "stop-live-empty", taps: [".full"], trip: "none" },
  { fixture: "stop-live-trips", taps: [".full", ".leaves"], trip: "trip-live" },
  { fixture: "line-live", taps: [".link.under", ".run + .actions .more"], trip: "trip-live" },
  { fixture: "stop-live-trips", taps: [".open-trip"], trip: "none" },
];
/** 320 is a phone, and a chat column; 768 a wide chat. */
const WIDTHS = [320, 768];
const LANGUAGES = ["he", "en"] as const;
const SCHEMES = ["light", "dark"] as const;
const TRIPS = ["none", "trip-live", "trip-planned"];
const FIXTURE_DIR = new URL("../test/fixtures/views/", import.meta.url);

const problemList = type({ rule: "string", element: "string" }).array();
const sizeList = type("number[]");
const logger = createLogger({ scope: "a11y" });

/** One tool result from the fixtures. */
async function fixtureData(name: string): Promise<unknown> {
  return await Bun.file(new URL(`${name}.json`, FIXTURE_DIR)).json();
}

/**
 * The view as an Apps SDK host shows it: the tool result, locale and theme on
 * `window.openai` before the view's script runs (the view's own fallback path).
 */
async function viewPage({ fixture, trip, language, scheme }: ViewPageProps): Promise<Response> {
  if (!FIXTURES.includes(fixture) || !TRIPS.includes(trip)) {
    return new Response("not found", { status: 404 });
  }
  const toolOutput = await fixtureData(fixture);
  // Without a trip, the server fails to answer for one.
  const answers = {
    refresh_stop_board: toolOutput,
    refresh_trip: trip === "none" ? null : await fixtureData(trip),
    refresh_line_map: await fixtureData("line-live"),
  };
  const host = JSON.stringify({ toolOutput, locale: language, theme: scheme, answers }).replaceAll(
    "<",
    "\\u003c",
  );
  const html = transitViewHtml(undefined).replace(
    "<script>",
    // callTool lets a live board draw its "updates every 30 seconds" line, which axe checks too.
    `<script>window.openai = ${host}; window.openai.callTool = async (name) => { const data = window.openai.answers[name]; return data ? { structuredContent: data } : { isError: true, content: [] }; }; window.openai.requestDisplayMode = async (wanted) => wanted;</script>\n<script>`,
  );
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/** Problems axe finds in the view seen this way, every row shown, plus sideways scrolling. */
async function checkVisit({
  origin,
  fixture,
  taps,
  trip,
  width,
  language,
  scheme,
}: CheckVisitProps): Promise<number> {
  await using view = new Bun.WebView({ backend: "chrome", width, height: 800 });
  await view.navigate(`${origin}/view/${fixture}/${trip}/${language}/${scheme}`);
  await view.evaluate(`(() => { ${axeSource} })()`);
  const found = problemList.assert(
    await view.evaluate(`(async () => {
      document.querySelector("button.more[aria-expanded]")?.click();
      for (const selector of ${JSON.stringify(taps)}) {
        document.querySelector(selector).click();
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const result = await axe.run(document, { runOnly: ${JSON.stringify(RULES)} });
      const problems = result.violations.flatMap((violation) =>
        violation.nodes.map((node) => ({ rule: violation.id, element: node.html.slice(0, 200) })));
      if (document.documentElement.scrollWidth > innerWidth) {
        problems.push({ rule: "view scrolls sideways", element: "html" });
      }
      if (!document.querySelector("h1")) {
        problems.push({ rule: "the tool result was not drawn", element: "main" });
      }
      return problems;
    })()`),
  );
  for (const problem of found) {
    logger.error("accessibility problem", {
      fixture,
      taps: taps.join(" "),
      width,
      language,
      scheme,
      ...problem,
    });
  }
  return found.length;
}

/**
 * The view grows when "Show all" opens and must shrink back when it closes. The
 * window is taller than the board, as a frame is once the host has grown it, so
 * a size taken from the window (not the content) can't pass.
 */
async function checkResize({ origin, fixture }: CheckResizeProps): Promise<number> {
  await using view = new Bun.WebView({ backend: "chrome", width: 390, height: 3000 });
  await view.navigate(`${origin}/view/${fixture}/none/he/light`);
  const heights = sizeList.assert(
    await view.evaluate(`(async () => {
      const sizes = [];
      addEventListener("message", (event) => {
        if (event.data?.method === "ui/notifications/size-changed") {
          sizes.push(event.data.params.height);
        }
      });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
      const button = document.querySelector("button.more[aria-expanded]");
      if (!button) {
        return [];
      }
      await settle();
      const before = Math.ceil(document.body.getBoundingClientRect().height);
      button.click();
      await settle();
      const open = sizes.at(-1) ?? 0;
      button.click();
      await settle();
      return [before, open, sizes.at(-1) ?? 0];
    })()`),
  );
  const [before = 0, open = 0, after = 0] = heights;
  if (heights.length && !(open > before && after === before && before < 3000)) {
    logger.error("view keeps its height after Show fewer", { fixture, before, open, after });
    return 1;
  }
  return 0;
}

/**
 * Tap through the pages as a reader does, on a phone: a row opens its trip,
 * the reader's own stop goes back to the board, another stop opens its board,
 * the map's bus opens its trip, the full screen opens and closes, and Back
 * leads out one page at a time.
 */
async function checkFlow({ origin, language }: CheckFlowProps): Promise<number> {
  await using view = new Bun.WebView({ backend: "chrome", width: 390, height: 800 });
  await view.navigate(`${origin}/view/stop-live-trips/trip-live/${language}/light`);
  const found = type("string[]").assert(
    await view.evaluate(`(async () => {
      const problems = [];
      const shown = () =>
        document.querySelector(".sign") ? "full screen" :
        document.querySelector(".map") ? "map" : document.querySelector(".run") ? "trip" : document.querySelector("tbody") ? "board" : "nothing";
      const step = async (name, selector, expected) => {
        const target = document.querySelector(selector);
        if (!target) {
          problems.push(name + ": nothing to tap");
          return;
        }
        target.click();
        await new Promise((resolve) => setTimeout(resolve, 50));
        const depth = document.querySelector(".back") ? 1 : 0;
        const now = shown() + (depth ? " with a way back" : "");
        if (now !== expected) {
          problems.push(name + ": shows " + now + ", not " + expected);
        }
      };
      await step("tap a row", ".tap .time", "trip with a way back");
      if (document.activeElement?.tagName !== "H1") {
        problems.push("tap a row: focus is not on the trip's title");
      }
      await step("tap your stop", ".yours .name", "board");
      if (!document.activeElement?.matches(".open-trip")) {
        problems.push("tap your stop: focus is not back on the row");
      }
      await step("tap a destination", ".open-trip", "trip with a way back");
      await step("open the folded stops", ".link.under", "trip with a way back");
      await step("tap another stop", ".run li .name", "board with a way back");
      await step("back to the trip", ".back", "trip with a way back");
      await step("show the line on the map", '[data-opens="line"]', "map with a way back");
      if (!document.querySelector(".run .picked .rides")) {
        problems.push("show the line on the map: the trip's vehicle is not picked");
      }
      // Tap the picture itself, a little beside what is meant, as a finger does.
      const tapMap = async (tag) => {
        const places = [...document.querySelectorAll(".map > svg " + tag)];
        const box = places.at(tag === "rect" ? 0 : 8).getBoundingClientRect();
        document.querySelector(".map > svg").dispatchEvent(
          new MouseEvent("click", { clientX: box.left + box.width / 2 + 3, clientY: box.top + box.height / 2 - 2, bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 50));
      };
      await tapMap("circle");
      await step("open the stop tapped on the map", ".picked-card .more", "board with a way back");
      await step("back to the map", ".back", "map with a way back");
      await tapMap("rect");
      await step("open the bus tapped on the map", ".picked-card .more", "trip with a way back");
      await step("back to the map", ".back", "map with a way back");
      await step("tap a bus between its stops", ".rides", "trip with a way back");
      await step("back to the map", ".back", "map with a way back");
      await step("back to the trip", ".back", "trip with a way back");
      await step("back to the board", ".back", "board");
      await step("open the full screen", ".full", "full screen");
      if (document.documentElement.scrollHeight > innerHeight) {
        problems.push("open the full screen: it scrolls");
      }
      await step("tap an arrival on it", ".leaves", "trip with a way back");
      await step("back to the full screen", ".back", "full screen");
      await step("leave the full screen", ".full", "board");
      return problems;
    })()`),
  );
  for (const problem of found) {
    logger.error("the view's pages don't lead where they should", { language, problem });
  }
  return found.length;
}

/** Check every tool result at every width, in both languages, light and dark. Needs Chrome installed. */
async function main(): Promise<number> {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: {
      "/view/:fixture/:trip/:language/:scheme": async (request) => await viewPage(request.params),
    },
    fetch: () => new Response("not found", { status: 404 }),
  });
  const boards = FIXTURES.map((fixture) => ({ fixture, taps: [], trip: "none" }));
  const visits: Visit[] = [...boards, ...TAPPED].flatMap((page) =>
    WIDTHS.flatMap((width) =>
      LANGUAGES.flatMap((language) =>
        SCHEMES.map((scheme) => ({ ...page, width, language, scheme })),
      ),
    ),
  );
  let problems = 0;
  for (const visit of visits) {
    problems += await checkVisit({ origin: server.url.origin, ...visit });
  }
  for (const fixture of FIXTURES) {
    problems += await checkResize({ origin: server.url.origin, fixture });
  }
  for (const language of LANGUAGES) {
    problems += await checkFlow({ origin: server.url.origin, language });
  }
  await server.stop(true);
  logger.info("checked", { visits: visits.length, problems });
  return problems === 0 ? 0 : 1;
}

process.exit(await main());
