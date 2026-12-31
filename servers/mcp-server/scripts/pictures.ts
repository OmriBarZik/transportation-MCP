import { loadFonts } from "@transit/brand";
import { checkPictures } from "@transit/pictures";
import { BOARDS, TAPPED, showView } from "./view-page.ts";
import type { LooksPageProps } from "./pictures.types.ts";

const ROOT = new URL("../test/", import.meta.url);
const HEBREW = { language: "he", scheme: "light" };
const DARK_ENGLISH = { language: "en", scheme: "dark" };
/** A phone in all four looks, and a wide chat in two of them, which cover both directions and both themes. */
const SIZES = [
  {
    size: "phone",
    width: 390,
    looks: [
      HEBREW,
      { language: "he", scheme: "dark" },
      { language: "en", scheme: "light" },
      DARK_ENGLISH,
    ],
  },
  { size: "wide", width: 768, looks: [HEBREW, DARK_ENGLISH] },
] as const;
/** The full screen fills its window, so it needs a height of its own. */
const SCREEN_HEIGHT = 800;
const GAP = 16;
/** Every stop of a trip or a line draws the same rows once more, in the largest pictures of all. */
const PAGES = [...BOARDS, ...TAPPED].filter(({ name }) => !name.endsWith("all-stops"));

/**
 * In the page: tap what a reader taps in each frame, then make the frame as tall
 * as its view, as a chat app does.
 */
const DRAW = `
  const { taps, screenHeight } = window.page;
  const frames = [...document.querySelectorAll("iframe")];
  const wait = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  async function draw(frame) {
    const inside = frame.contentDocument;
    const until = performance.now() + 10000;
    const find = async (selector) => {
      for (;;) {
        const found = inside.querySelector(selector);
        if (found) { return found; }
        if (performance.now() > until) { throw new Error("not in the view: " + selector); }
        await new Promise((done) => setTimeout(done, 20));
      }
    };
    await find("h1");
    for (const selector of taps) {
      (await find(selector)).click();
      await wait();
      await new Promise((done) => setTimeout(done, 50));
    }
    // No tile can load here. The view then takes them away with their credit, a moment later.
    while (inside.querySelector(".map image")) { await wait(); }
    // Only one frame at a time can have the focus, so none shows it.
    inside.activeElement?.blur();
    await inside.fonts.ready;
    await wait();
    const isFull = inside.querySelector(".sign");
    frame.height = isFull ? screenHeight : Math.ceil(inside.body.getBoundingClientRect().height);
    await inside.fonts.ready;
    await wait();
  }
  window.drawn = new Promise((done) => addEventListener("load", done)).then(async () => {
    for (const frame of frames) { await draw(frame); }
    await wait();
    return Math.ceil(document.body.getBoundingClientRect().height);
  });
`;

/** One page of the view in every look, each in a frame, as a chat app shows it. */
function looksPage({ page, size: { width, looks } }: LooksPageProps): Response {
  const frames = looks.map(
    ({ language, scheme }) =>
      `<iframe width="${width}" height="${SCREEN_HEIGHT}" src="/view/${page.fixture}/${page.trip}/${language}/${scheme}"></iframe>`,
  );
  const props = JSON.stringify({ taps: page.taps, screenHeight: SCREEN_HEIGHT });
  const html = `<!doctype html>
<style>body { display: flex; align-items: start; gap: ${GAP}px; margin: 0; background: #808080; } iframe { display: block; flex: none; border: 0; }</style>
${frames.join("\n")}
<script>window.page = ${props}; ${DRAW}</script>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/** `bun run pictures`: every page of the view, in every look, against its approved picture. */
async function main(): Promise<number> {
  const fonts = await loadFonts();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: {
      "/looks/:name/:size": ({ params }) => {
        const page = PAGES.find(({ name }) => name === params.name);
        const found = SIZES.find(({ size }) => size === params.size);
        return page && found ? looksPage({ page, size: found }) : new Response("", { status: 404 });
      },
      "/view/:fixture/:trip/:language/:scheme": async ({ params, url }) =>
        await showView({ ...params, siteOrigin: new URL(url).origin }),
      // The website's fonts, at the address the view asks for them.
      "/assets/:hash/:file": ({ params }) => {
        const font = fonts.get(params.file);
        return font ? new Response(font.body) : new Response("", { status: 404 });
      },
    },
  });
  const status = await checkPictures({
    root: ROOT,
    origin: server.url.origin,
    pictures: PAGES.flatMap(({ name }) =>
      SIZES.map(({ size, width, looks }) => ({
        file: `${name}.${size}.png`,
        path: `/looks/${name}/${size}`,
        width: looks.length * width + (looks.length - 1) * GAP,
      })),
    ),
    ready: "window.drawn",
    scale: 1,
  });
  await server.stop(true);
  return status;
}

process.exit(await main());
