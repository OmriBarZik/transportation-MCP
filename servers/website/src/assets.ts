import APPLE_ICON from "./assets/apple-touch-icon.png" with { type: "file" };
import FAVICON from "./assets/favicon.ico" with { type: "file" };
import BUS_STOP from "./assets/bus-stop.svg" with { type: "text" };
import ICON from "./assets/icon.svg" with { type: "text" };
import CSS from "./assets/site.css" with { type: "text" };
import SCRIPT from "./assets/site.client.js" with { type: "text" };
import KARANTINA_HEBREW from "./assets/fonts/Karantina-hebrew-700.woff2" with { type: "file" };
import KARANTINA_LATIN from "./assets/fonts/Karantina-latin-700.woff2" with { type: "file" };
import MIRIAM_HEBREW from "./assets/fonts/MiriamLibre-hebrew-400.woff2" with { type: "file" };
import MIRIAM_HEBREW_BOLD from "./assets/fonts/MiriamLibre-hebrew-700.woff2" with { type: "file" };
import MIRIAM_LATIN from "./assets/fonts/MiriamLibre-latin-400.woff2" with { type: "file" };
import MIRIAM_LATIN_BOLD from "./assets/fonts/MiriamLibre-latin-700.woff2" with { type: "file" };
import type { TextAssetProps } from "./assets.types.ts";
import type { Asset } from "./website.types.ts";

const FONTS = {
  "karantina-hebrew-700.woff2": KARANTINA_HEBREW,
  "karantina-latin-700.woff2": KARANTINA_LATIN,
  "miriam-hebrew-400.woff2": MIRIAM_HEBREW,
  "miriam-hebrew-700.woff2": MIRIAM_HEBREW_BOLD,
  "miriam-latin-400.woff2": MIRIAM_LATIN,
  "miriam-latin-700.woff2": MIRIAM_LATIN_BOLD,
};

/** A short hash of a file's content. */
function hashOf(content: string | Uint8Array): string {
  return Bun.hash(content).toString(36);
}

/** A text file as an asset. */
function textAsset({ body, type }: TextAssetProps): Asset {
  return { body, type, hash: hashOf(body) };
}

/** Every font, read into memory once. */
async function loadFonts(): Promise<Map<string, Asset>> {
  const fonts = new Map<string, Asset>();
  for (const [name, path] of Object.entries(FONTS)) {
    const body = await Bun.file(path).bytes();
    fonts.set(name, { body, type: "font/woff2", hash: hashOf(body) });
  }
  return fonts;
}

const fonts = await loadFonts();

/**
 * Icons at the fixed addresses that browsers, phones and favicon services ask
 * for without reading the page. Drawn from `icon.svg`: redo them when it changes.
 */
export const ICONS = {
  favicon: { body: await Bun.file(FAVICON).bytes(), type: "image/x-icon" },
  apple: { body: await Bun.file(APPLE_ICON).bytes(), type: "image/png" },
};

/** Every file the pages load, by name. All of them are inside the executable. */
export const ASSETS: ReadonlyMap<string, Asset> = new Map([
  ...fonts,
  // The stylesheet names fonts by file name; each becomes the font's own address.
  [
    "site.css",
    textAsset({
      body: CSS.replaceAll(
        /url\("([a-z0-9-]+\.woff2)"\)/g,
        (_match, name: string) => `url("/assets/${fonts.get(name)?.hash}/${name}")`,
      ),
      type: "text/css; charset=utf-8",
    }),
  ],
  ["site.js", textAsset({ body: SCRIPT, type: "text/javascript; charset=utf-8" })],
  ["bus-stop.svg", textAsset({ body: BUS_STOP, type: "image/svg+xml" })],
  ["icon.svg", textAsset({ body: ICON, type: "image/svg+xml" })],
]);

/** The address of a file: its hash is part of it, so a changed file is a new address. */
export function assetUrl(name: string): string {
  const asset = ASSETS.get(name);
  if (!asset) {
    throw new Error(`unknown asset ${name}`);
  }
  return `/assets/${asset.hash}/${name}`;
}
