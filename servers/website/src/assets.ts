import APPLE_ICON from "./assets/apple-touch-icon.png" with { type: "file" };
import FAVICON from "./assets/favicon.ico" with { type: "file" };
import BUS_STOP from "@transit/brand/illustrations/bus-stop.svg" with { type: "text" };
import LOGO from "@transit/brand/illustrations/logo.svg" with { type: "text" };
import CSS from "../dist/pages/assets/site.css" with { type: "text" };
import SCRIPT from "../dist/pages/assets/site.js" with { type: "text" };
import { MINUTE_CSS, assetHash, fontFaceCss, loadFonts } from "@transit/brand";
import type { TextAssetProps } from "./assets.types.ts";
import type { Asset } from "./website.types.ts";

/** A text file as an asset. */
function textAsset({ body, type }: TextAssetProps): Asset {
  return { body, type, hash: assetHash(body) };
}

const fontFiles = await loadFonts();
/** Every font as an asset; the website also serves them to the MCP server's view. */
const fonts = new Map<string, Asset>(
  [...fontFiles].map(([name, font]) => [
    name,
    { body: font.body, type: "font/woff2", hash: font.hash },
  ]),
);

/**
 * Icons at the fixed addresses that browsers, phones and favicon services ask
 * for without reading the page. Drawn from the brand's `logo.svg`: redo them when it changes.
 */
export const ICONS = {
  favicon: { body: await Bun.file(FAVICON).bytes(), type: "image/x-icon" },
  apple: { body: await Bun.file(APPLE_ICON).bytes(), type: "image/png" },
};

/** Every file the pages load, by name. All of them are inside the executable. */
export const ASSETS: ReadonlyMap<string, Asset> = new Map([
  ...fonts,
  // Astro's stylesheet has the tokens and the components. The fonts' rules hold addresses that only the website knows.
  [
    "site.css",
    textAsset({
      body: `${fontFaceCss({ origin: "", fonts: fontFiles })}\n${MINUTE_CSS}\n${CSS}`,
      type: "text/css; charset=utf-8",
    }),
  ],
  ["site.js", textAsset({ body: SCRIPT, type: "text/javascript; charset=utf-8" })],
  ["bus-stop.svg", textAsset({ body: BUS_STOP, type: "image/svg+xml" })],
  ["icon.svg", textAsset({ body: LOGO, type: "image/svg+xml" })],
]);

/** The address of a file: its hash is part of it, so a changed file is a new address. */
export function assetUrl(name: string): string {
  const asset = ASSETS.get(name);
  if (!asset) {
    throw new Error(`unknown asset ${name}`);
  }
  return `/assets/${asset.hash}/${name}`;
}
