import { mkdir, readdir, rm } from "node:fs/promises";
import { parseArgs } from "node:util";
import { type } from "arktype";
import { createLogger } from "@transit/logger";
import type {
  CheckLeftoversProps,
  CheckProps,
  CompareProps,
  Picture,
  TakeProps,
  Verdict,
} from "./pictures.types.ts";

/**
 * `bun run pictures`: take a picture of every story and compare it with the
 * approved one in pictures/. A change fails, and leaves the new picture and the
 * difference in changed/. `--update` replaces the approved pictures instead.
 *
 * Pictures are the same only from the same Chrome on Linux, so CI takes them
 * with the one named in chrome.json.
 */

const ROOT = new URL("../", import.meta.url);
const APPROVED = new URL("pictures/", ROOT);
const CHANGED = new URL("changed/", ROOT);
const BUILT = new URL("dist/", ROOT);
const SIZES = [
  { size: "phone", width: 390 },
  { size: "wide", width: 820 },
] as const;
/** Chrome now and then draws a pixel or two differently; a real change moves far more. */
const STRAY_PIXELS = 10;
const TABS = 4;
/** One rendering everywhere: no system font settings, screen colours or tuning. */
const CHROME_FLAGS = [
  "--no-sandbox",
  "--hide-scrollbars",
  "--force-color-profile=srgb",
  "--font-render-hinting=none",
  "--disable-lcd-text",
];

const storyIndex = type({ entries: { "[string]": { id: "string", type: "string" } } });
const box = type({ width: "number", height: "number" });
const screenshot = type({ data: "string" });
const difference = type({ pixels: "number", picture: "string" });
const logger = createLogger({ scope: "pictures" });

/** Every picture there should be, from the built Storybook's own list of stories. */
async function listPictures(): Promise<Picture[]> {
  const { entries } = storyIndex.assert(await Bun.file(new URL("index.json", BUILT)).json());
  return Object.values(entries)
    .filter((entry) => entry.type === "story")
    .flatMap(({ id }) =>
      SIZES.map(({ size, width }) => ({ story: id, size, width, file: `${id}.${size}.png` })),
    );
}

/** A picture of one story in its four looks, as tall as they are. */
async function takePicture({ view, origin, picture }: TakeProps): Promise<Uint8Array> {
  const { story, width } = picture;
  const metrics = { width, height: 800, deviceScaleFactor: 2, mobile: false };
  await view.cdp("Emulation.setDeviceMetricsOverride", metrics);
  await view.navigate(`${origin}/iframe.html?id=${story}&viewMode=story&globals=looks:all`);
  const { height } = box.assert(
    await view.evaluate(`(async () => {
      const until = performance.now() + 10000;
      while (document.querySelectorAll(".surface").length !== 4) {
        if (performance.now() > until) {
          throw new Error("the story was not drawn: " + document.body.innerText.slice(0, 300));
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { width, height } = document.querySelector("#storybook-root").getBoundingClientRect();
      return { width, height: Math.ceil(height) };
    })()`),
  );
  const { data } = screenshot.assert(
    await view.cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 },
    }),
  );
  return Buffer.from(data, "base64");
}

/**
 * How many pixels differ, compared in Chrome itself, and one picture that shows
 * it: before, after, and the changed pixels in red.
 */
async function compare({ view, approved, taken }: CompareProps): Promise<typeof difference.infer> {
  const sources = [approved, taken].map((bytes) => Buffer.from(bytes).toString("base64"));
  return difference.assert(
    await view.evaluate(`(async () => {
      const [before, after] = await Promise.all(${JSON.stringify(sources)}.map(async (data) => {
        const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
        return await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      }));
      const width = Math.max(before.width, after.width);
      const height = Math.max(before.height, after.height);
      const pixelsOf = (image) => {
        const context = new OffscreenCanvas(width, height).getContext("2d");
        context.drawImage(image, 0, 0);
        return new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
      };
      const [old, now] = [pixelsOf(before), pixelsOf(after)];
      const changed = new Uint32Array(old.length).fill(0xffffffff);
      let pixels = 0;
      for (let index = 0; index < old.length; index++) {
        if (old[index] !== now[index]) {
          pixels++;
          changed[index] = 0xff0000ff;
        }
      }
      const [right, down] = width > height ? [0, height + 40] : [width + 40, 0];
      const canvas = new OffscreenCanvas(width + right * 2, height + down * 2);
      const context = canvas.getContext("2d");
      context.fillStyle = "#808080";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(before, 0, 0);
      context.drawImage(after, right, down);
      const image = new ImageData(new Uint8ClampedArray(changed.buffer), width, height);
      context.putImageData(image, right * 2, down * 2);
      const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
      const letters = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
      return { pixels, picture: btoa(letters) };
    })()`),
  );
}

/** Take a picture and hold it against the approved one, or approve it. */
async function check({ view, origin, picture, isUpdate }: CheckProps): Promise<Verdict> {
  const { file } = picture;
  const taken = await takePicture({ view, origin, picture });
  const approvedFile = Bun.file(new URL(file, APPROVED));
  if (!(await approvedFile.exists())) {
    await Bun.write(new URL(file, isUpdate ? APPROVED : CHANGED), taken);
    return { file, problem: isUpdate ? "" : "has no approved picture" };
  }
  const approved = await approvedFile.bytes();
  const { pixels, picture: shown } = await compare({ view, approved, taken });
  if (pixels <= STRAY_PIXELS) {
    return { file, problem: "" };
  }
  if (isUpdate) {
    await Bun.write(approvedFile, taken);
    return { file, problem: "" };
  }
  await Bun.write(new URL(file, CHANGED), taken);
  await Bun.write(new URL(`compare-${file}`, CHANGED), Buffer.from(shown, "base64"));
  return { file, problem: `looks different (${pixels} pixels)` };
}

/** Approved pictures of stories that are gone: removed with `--update`, else a problem. */
async function checkLeftovers({ expected, isUpdate }: CheckLeftoversProps): Promise<Verdict[]> {
  await mkdir(APPROVED, { recursive: true });
  const leftovers = (await readdir(APPROVED)).filter((file) => !expected.has(file));
  if (isUpdate) {
    await Promise.all(leftovers.map(async (file) => await rm(new URL(file, APPROVED))));
    return [];
  }
  return leftovers.map((file) => ({ file, problem: "is of a story that is gone" }));
}

/** Check or approve every picture, a few tabs at a time. Needs Chrome and a built Storybook. */
async function main(): Promise<number> {
  const { values } = parseArgs({ options: { update: { type: "boolean", default: false } } });
  const isUpdate = values.update;
  await rm(CHANGED, { recursive: true, force: true });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      const file = Bun.file(new URL(`.${new URL(request.url).pathname}`, BUILT));
      return (await file.exists()) ? new Response(file) : new Response("", { status: 404 });
    },
  });
  const pictures = await listPictures();
  const expected = new Set(pictures.map(({ file }) => file));
  const verdicts = await checkLeftovers({ expected, isUpdate });
  const queue = [...pictures];
  const work = async (): Promise<void> => {
    await using view = new Bun.WebView({ backend: { type: "chrome", argv: CHROME_FLAGS } });
    // A page must be open before Chrome takes settings for it.
    await view.navigate("about:blank");
    for (let picture = queue.shift(); picture; picture = queue.shift()) {
      verdicts.push(await check({ view, origin: server.url.origin, picture, isUpdate }));
    }
  };
  await Promise.all(Array.from({ length: TABS }, work));
  await server.stop(true);
  const problems = verdicts.filter(({ problem }) => problem);
  for (const { file, problem } of problems) {
    logger.error("picture", { file, problem });
  }
  logger.info(isUpdate ? "approved" : "checked", {
    pictures: pictures.length,
    problems: problems.length,
  });
  return problems.length === 0 ? 0 : 1;
}

process.exit(await main());
