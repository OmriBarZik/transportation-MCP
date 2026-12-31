import { type } from "arktype";
import { checkPictures } from "@transit/pictures";
import type { Picture } from "@transit/pictures";

const ROOT = new URL("../", import.meta.url);
const BUILT = new URL("dist/", ROOT);
const SIZES = [
  { size: "phone", width: 390 },
  { size: "wide", width: 820 },
] as const;
/** Waits for a story in its four looks. */
const READY = `(async () => {
  const until = performance.now() + 10000;
  while (document.querySelectorAll(".surface").length !== 4) {
    if (performance.now() > until) {
      throw new Error("the story was not drawn: " + document.body.innerText.slice(0, 300));
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return Math.ceil(document.querySelector("#storybook-root").getBoundingClientRect().height);
})()`;

const storyIndex = type({ entries: { "[string]": { id: "string", type: "string" } } });

/** Every picture there should be, from the built Storybook's own list of stories. */
async function listPictures(): Promise<Picture[]> {
  const { entries } = storyIndex.assert(await Bun.file(new URL("index.json", BUILT)).json());
  return Object.values(entries)
    .filter((entry) => entry.type === "story")
    .flatMap(({ id }) =>
      SIZES.map(({ size, width }) => ({
        file: `${id}.${size}.png`,
        path: `/iframe.html?id=${id}&viewMode=story&globals=looks:all`,
        width,
      })),
    );
}

/** `bun run pictures`: every story against its approved picture. Needs a built Storybook. */
async function main(): Promise<number> {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const file = Bun.file(new URL(`.${new URL(request.url).pathname}`, BUILT));
      return (await file.exists()) ? new Response(file) : new Response("", { status: 404 });
    },
  });
  const status = await checkPictures({
    root: ROOT,
    origin: server.url.origin,
    pictures: await listPictures(),
    ready: READY,
    scale: 2,
  });
  await server.stop(true);
  return status;
}

process.exit(await main());
