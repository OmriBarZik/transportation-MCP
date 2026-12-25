import KARANTINA_HEBREW from "./fonts/Karantina-hebrew-700.woff2" with { type: "file" };
import KARANTINA_LATIN from "./fonts/Karantina-latin-700.woff2" with { type: "file" };
import MIRIAM_HEBREW from "./fonts/MiriamLibre-hebrew-400.woff2" with { type: "file" };
import MIRIAM_HEBREW_BOLD from "./fonts/MiriamLibre-hebrew-700.woff2" with { type: "file" };
import MIRIAM_LATIN from "./fonts/MiriamLibre-latin-400.woff2" with { type: "file" };
import MIRIAM_LATIN_BOLD from "./fonts/MiriamLibre-latin-700.woff2" with { type: "file" };
import type { FontAsset, FontFace, FontFaceCssProps } from "./fonts.types.ts";

/** Each font file, by the name it is served under. */
const FONT_FILES = {
  "karantina-hebrew-700.woff2": KARANTINA_HEBREW,
  "karantina-latin-700.woff2": KARANTINA_LATIN,
  "miriam-hebrew-400.woff2": MIRIAM_HEBREW,
  "miriam-hebrew-700.woff2": MIRIAM_HEBREW_BOLD,
  "miriam-latin-400.woff2": MIRIAM_LATIN,
  "miriam-latin-700.woff2": MIRIAM_LATIN_BOLD,
};

const HEBREW = "U+0590-05FF, U+200C-2010, U+20AA, U+FB1D-FB4F";
const LATIN = "U+0000-00FF, U+2011-206F, U+20AC";

/**
 * Every `@font-face` rule. Karantina is for headlines only: its 8 and 0 look the
 * same, so no number is ever set in it. Miriam Libre is the text.
 */
export const FONT_FACES: readonly FontFace[] = [
  { family: "Karantina", weight: 700, file: "karantina-hebrew-700.woff2", range: HEBREW },
  { family: "Karantina", weight: 700, file: "karantina-latin-700.woff2", range: LATIN },
  { family: "Miriam Libre", weight: 400, file: "miriam-hebrew-400.woff2", range: HEBREW },
  { family: "Miriam Libre", weight: 400, file: "miriam-latin-400.woff2", range: LATIN },
  { family: "Miriam Libre", weight: 700, file: "miriam-hebrew-700.woff2", range: HEBREW },
  { family: "Miriam Libre", weight: 700, file: "miriam-latin-700.woff2", range: LATIN },
];

/** A short hash of a file's content: the part of an asset's address that changes with it. */
export function assetHash(content: string | Uint8Array): string {
  return Bun.hash(content).toString(36);
}

/** Every font file, read into memory once, with its hash. */
export async function loadFonts(): Promise<Map<string, FontAsset>> {
  const fonts = new Map<string, FontAsset>();
  for (const [name, path] of Object.entries(FONT_FILES)) {
    const body = await Bun.file(path).bytes();
    fonts.set(name, { body, hash: assetHash(body) });
  }
  return fonts;
}

/**
 * The `@font-face` rules, each pointing at the font's address on the website
 * (`/assets/<hash>/<file>`), so the website and the view load the very same files.
 */
export function fontFaceCss({ origin, fonts }: FontFaceCssProps): string {
  return FONT_FACES.map(
    (face) => `@font-face {
  font-family: "${face.family}";
  src: url("${origin}/assets/${fonts.get(face.file)?.hash ?? ""}/${face.file}");
  font-weight: ${face.weight};
  font-display: swap;
  unicode-range: ${face.range};
}`,
  ).join("\n");
}
