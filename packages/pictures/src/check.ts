import { mkdir, readdir, rm } from "node:fs/promises";
import { parseArgs } from "node:util";
import { type } from "arktype";
import { createLogger } from "@transit/logger";
import type {
  CheckProps,
  CheckPicturesProps,
  CompareProps,
  TakeProps,
  Verdict,
} from "./check.types.ts";

/** Chrome now and then draws a pixel or two differently; a real change moves far more. */
const STRAY_PIXELS = 10;
const TABS = 4;
/**
 * One rendering everywhere: no system font settings, screen colours or tuning.
 * Nothing but this computer's own pages is found, so no picture depends on the network.
 */
const CHROME_FLAGS = [
  "--no-sandbox",
  "--hide-scrollbars",
  "--force-color-profile=srgb",
  "--font-render-hinting=none",
  "--disable-lcd-text",
  "--no-proxy-server",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
];

const pageHeight = type("number");
const screenshot = type({ data: "string" });
const difference = type({ pixels: "number", picture: "string" });
const logger = createLogger({ scope: "pictures" });

/** A picture of one page, as tall as what it shows. */
async function takePicture({ view, picture, check }: TakeProps): Promise<Uint8Array> {
  const { path, width } = picture;
  const metrics = { width, height: 800, deviceScaleFactor: check.scale, mobile: false };
  await view.cdp("Emulation.setDeviceMetricsOverride", metrics);
  await view.navigate(`${check.origin}${path}`);
  const height = pageHeight.assert(await view.evaluate(check.ready));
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
async function checkOne({ view, picture, check }: TakeProps): Promise<Verdict> {
  const { file } = picture;
  const { approved, changed, isUpdate } = check;
  const taken = await takePicture({ view, picture, check });
  const approvedFile = Bun.file(new URL(file, approved));
  if (!(await approvedFile.exists())) {
    await Bun.write(new URL(file, isUpdate ? approved : changed), taken);
    return { file, problem: isUpdate ? "" : "has no approved picture" };
  }
  const { pixels, picture: shown } = await compare({
    view,
    approved: await approvedFile.bytes(),
    taken,
  });
  if (pixels <= STRAY_PIXELS) {
    return { file, problem: "" };
  }
  if (isUpdate) {
    await Bun.write(approvedFile, taken);
    return { file, problem: "" };
  }
  await Bun.write(new URL(file, changed), taken);
  await Bun.write(new URL(`compare-${file}`, changed), Buffer.from(shown, "base64"));
  return { file, problem: `looks different (${pixels} pixels)` };
}

/** Approved pictures of pages that are gone: removed with `--update`, else a problem. */
async function checkLeftovers({ approved, pictures, isUpdate }: CheckProps): Promise<Verdict[]> {
  await mkdir(approved, { recursive: true });
  const expected = new Set(pictures.map(({ file }) => file));
  const leftovers = (await readdir(approved)).filter((file) => !expected.has(file));
  if (isUpdate) {
    await Promise.all(leftovers.map(async (file) => await rm(new URL(file, approved))));
    return [];
  }
  return leftovers.map((file) => ({ file, problem: "is of a page that is gone" }));
}

/**
 * Take every picture, a few tabs at a time, and compare each with the approved one
 * in pictures/. One that differs fails, and leaves the new picture and the difference
 * in changed/. `--update` replaces the approved pictures instead. Needs Chrome.
 *
 * Pictures are the same only from the same Chrome on Linux, so CI takes them
 * with the one named in chrome.json.
 */
export async function checkPictures(props: CheckPicturesProps): Promise<number> {
  const { values } = parseArgs({ options: { update: { type: "boolean", default: false } } });
  const check: CheckProps = {
    ...props,
    approved: new URL("pictures/", props.root),
    changed: new URL("changed/", props.root),
    isUpdate: values.update,
  };
  await rm(check.changed, { recursive: true, force: true });
  const verdicts = await checkLeftovers(check);
  const queue = [...check.pictures];
  const work = async (): Promise<void> => {
    await using view = new Bun.WebView({ backend: { type: "chrome", argv: CHROME_FLAGS } });
    // A page must be open before Chrome takes settings for it.
    await view.navigate("about:blank");
    for (let picture = queue.shift(); picture; picture = queue.shift()) {
      verdicts.push(await checkOne({ view, picture, check }));
    }
  };
  await Promise.all(Array.from({ length: TABS }, work));
  const problems = verdicts.filter(({ problem }) => problem);
  for (const { file, problem } of problems) {
    logger.error("picture", { file, problem });
  }
  logger.info(check.isUpdate ? "approved" : "checked", {
    pictures: check.pictures.length,
    problems: problems.length,
  });
  return problems.length === 0 ? 0 : 1;
}
