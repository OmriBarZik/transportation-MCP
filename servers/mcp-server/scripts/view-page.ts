import { transitViewHtml } from "../src/ui/view.ts";
import type { ShowViewProps, ViewPage } from "./view-page.types.ts";

const FIXTURE_DIR = new URL("../test/fixtures/views/", import.meta.url);
const TRIPS = ["none", "trip-live", "trip-planned"];

/** What the view draws for a tool result: live and planned boards, a line, and routes (test/fixtures/views). */
export const BOARDS: readonly ViewPage[] = [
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
  "stop-planned-taxi",
  "line-stops",
  "line-live",
  "line-taxi",
  "routes-live",
  "routes-missed",
  "routes-one",
  "routes-tomorrow",
  "routes-unavailable",
].map((fixture) => ({ name: fixture, fixture, taps: [], trip: "none" }));

/** Pages a reader opens by tapping, in order. */
export const TAPPED: readonly ViewPage[] = [
  { name: "trip-live", fixture: "stop-live-trips", taps: [".open-trip"], trip: "trip-live" },
  {
    name: "trip-live-all-stops",
    fixture: "stop-live-trips",
    taps: [".open-trip", ".trip-line + .actions button"],
    trip: "trip-live",
  },
  {
    name: "stop-live-days",
    fixture: "stop-live",
    taps: ['[data-ask="when"]'],
    trip: "none",
  },
  {
    name: "stop-live-lines",
    fixture: "stop-live",
    taps: ['[data-ask="line"]'],
    trip: "none",
  },
  {
    name: "stop-planned-days",
    fixture: "stop-planned-rail",
    taps: ['[data-ask="when"]'],
    trip: "none",
  },
  { name: "trip-planned", fixture: "stop-planned-bus", taps: [".open-trip"], trip: "trip-planned" },
  {
    name: "trip-on-map",
    fixture: "stop-live-trips",
    taps: [".open-trip", '[data-opens="line"]'],
    trip: "trip-live",
  },
  { name: "trip-from-map", fixture: "line-live", taps: [".rides"], trip: "trip-live" },
  { name: "full-screen", fixture: "stop-live-trips", taps: [".icon-button"], trip: "trip-live" },
  { name: "full-screen-behind", fixture: "stop-live-behind", taps: [".icon-button"], trip: "none" },
  { name: "full-screen-empty", fixture: "stop-live-empty", taps: [".icon-button"], trip: "none" },
  {
    name: "trip-from-full-screen",
    fixture: "stop-live-trips",
    taps: [".icon-button", ".leaves"],
    trip: "trip-live",
  },
  {
    name: "line-all-stops",
    fixture: "line-live",
    taps: [".text-button.small", ".trip-line + .actions button"],
    trip: "trip-live",
  },
  { name: "route-live", fixture: "routes-live", taps: [".route-card button"], trip: "trip-live" },
  {
    name: "route-missed",
    fixture: "routes-missed",
    taps: [".route-card button"],
    trip: "trip-live",
  },
  {
    name: "route-cancelled",
    fixture: "routes-one",
    taps: [".chips button:nth-child(2)"],
    trip: "trip-live",
  },
  {
    name: "trip-from-route",
    fixture: "routes-live",
    taps: [".route-card button", ".route-ride"],
    trip: "trip-live",
  },
  { name: "trip-failed", fixture: "stop-live-trips", taps: [".open-trip"], trip: "none" },
];

/** One tool result from the fixtures. */
async function fixtureData(name: string): Promise<unknown> {
  return await Bun.file(new URL(`${name}.json`, FIXTURE_DIR)).json();
}

/**
 * The view as an Apps SDK host shows it: the tool result, locale and theme on
 * `window.openai` before the view's script runs (the view's own fallback path).
 */
export async function showView({
  fixture,
  trip,
  language,
  scheme,
  siteOrigin,
}: ShowViewProps): Promise<Response> {
  if (!BOARDS.some(({ name }) => name === fixture) || !TRIPS.includes(trip)) {
    return new Response("not found", { status: 404 });
  }
  const toolOutput = await fixtureData(fixture);
  // Without a trip, the server fails to answer for one.
  const answers = {
    refresh_stop_board: toolOutput,
    refresh_trip: trip === "none" ? null : await fixtureData(trip),
    refresh_line_map: await fixtureData("line-live"),
    refresh_routes: toolOutput,
  };
  const host = JSON.stringify({ toolOutput, locale: language, theme: scheme, answers }).replaceAll(
    "<",
    "\\u003c",
  );
  const html = transitViewHtml(siteOrigin).replace(
    "<head>",
    // callTool lets a live board draw its "updates every 30 seconds" line, which axe checks too.
    () =>
      `<head><script>window.openai = ${host}; window.openai.callTool = async (name) => { const data = window.openai.answers[name]; return data ? { structuredContent: data } : { isError: true, content: [] }; }; window.openai.requestDisplayMode = async (wanted) => wanted;</script>`,
  );
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
