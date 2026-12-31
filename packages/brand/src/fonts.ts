import KARANTINA_HEBREW from "./fonts/Karantina-hebrew-700.woff2" with { type: "file" };
import KARANTINA_LATIN from "./fonts/Karantina-latin-700.woff2" with { type: "file" };
import MIRIAM_HEBREW from "./fonts/MiriamLibre-hebrew-400.woff2" with { type: "file" };
import MIRIAM_HEBREW_BOLD from "./fonts/MiriamLibre-hebrew-700.woff2" with { type: "file" };
import MIRIAM_LATIN from "./fonts/MiriamLibre-latin-400.woff2" with { type: "file" };
import MIRIAM_LATIN_BOLD from "./fonts/MiriamLibre-latin-700.woff2" with { type: "file" };
import type {
  FallbackCssProps,
  FallbackFace,
  FontAsset,
  FontFace,
  FontFaceCssProps,
} from "./fonts.types.ts";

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

const ARIAL = ["Arial", "ArialMT", "Liberation Sans"];
const ARIAL_BOLD = ["Arial Bold", "Arial-BoldMT", "Liberation Sans Bold"];
const ROBOTO = ["Roboto", "Roboto-Regular"];
const ROBOTO_BOLD = ["Roboto Bold", "Roboto-Bold", "Roboto"];
const NOTO = ["Noto Sans Hebrew", "NotoSansHebrew-Regular"];
const NOTO_BOLD = ["Noto Sans Hebrew Bold", "NotoSansHebrew-Bold", "Noto Sans Hebrew"];

/** How far each font reaches above and below its baseline, as a part of its size. */
const REACH: Readonly<Record<FallbackFace["family"], { ascent: number; descent: number }>> = {
  Karantina: { ascent: 0.859, descent: 0.153 },
  Miriam: { ascent: 0.969, descent: 0.344 },
};

/**
 * What shows until our fonts arrive: a font the device already has, made as wide
 * as ours, so the text doesn't move when they do. Arial is on computers and
 * iPhones. Android has Roboto, and Noto Sans Hebrew for Hebrew.
 *
 * `size` is our font's width over the device's, for the words of the website and
 * of the views' saved results. Each script has its own: Miriam Libre is narrower
 * than Arial in Hebrew and wider in Latin. Measure them again when a font changes.
 */
export const FALLBACK_FACES: readonly FallbackFace[] = [
  {
    family: "Karantina",
    from: "Arial",
    weight: 700,
    range: HEBREW,
    local: ARIAL_BOLD,
    size: 0.601,
  },
  { family: "Karantina", from: "Arial", weight: 700, range: LATIN, local: ARIAL_BOLD, size: 0.654 },
  {
    family: "Karantina",
    from: "Roboto",
    weight: 700,
    range: HEBREW,
    local: NOTO_BOLD,
    size: 0.611,
  },
  {
    family: "Karantina",
    from: "Roboto",
    weight: 700,
    range: LATIN,
    local: ROBOTO_BOLD,
    size: 0.696,
  },
  { family: "Miriam", from: "Arial", weight: 400, range: HEBREW, local: ARIAL, size: 0.975 },
  { family: "Miriam", from: "Arial", weight: 400, range: LATIN, local: ARIAL, size: 1.061 },
  { family: "Miriam", from: "Arial", weight: 700, range: HEBREW, local: ARIAL_BOLD, size: 0.943 },
  { family: "Miriam", from: "Arial", weight: 700, range: LATIN, local: ARIAL_BOLD, size: 1.037 },
  { family: "Miriam", from: "Roboto", weight: 400, range: HEBREW, local: NOTO, size: 0.971 },
  { family: "Miriam", from: "Roboto", weight: 400, range: LATIN, local: ROBOTO, size: 1.073 },
  { family: "Miriam", from: "Roboto", weight: 700, range: HEBREW, local: NOTO_BOLD, size: 0.958 },
  { family: "Miriam", from: "Roboto", weight: 700, range: LATIN, local: ROBOTO_BOLD, size: 1.096 },
];

/** One `@font-face` rule, on one line: the view carries all of them, and its page has a size limit. */
function fontFace(descriptors: Readonly<Record<string, string | number>>): string {
  const lines = Object.entries(descriptors).map(([name, value]) => `${name}:${value}`);
  return `@font-face{${lines.join(";")}}`;
}

/** A part of a font's size, as CSS writes it. */
function percent(part: number): string {
  return `${Number((part * 100).toFixed(1))}%`;
}

/** The rule of one resized fallback. `size-adjust` scales the reach too, so the reach is divided by it. */
function fallbackCss({ family, from, weight, range, local, size }: FallbackCssProps): string {
  const { ascent, descent } = REACH[family];
  return fontFace({
    "font-family": `"${family} ${from}"`,
    src: local.map((name) => `local("${name}")`).join(),
    "font-weight": weight,
    "size-adjust": percent(size),
    "ascent-override": percent(ascent / size),
    "descent-override": percent(descent / size),
    "unicode-range": range,
  });
}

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
 * (`/assets/<hash>/<file>`), so the website and the view load the very same files. After them, the fallbacks
 * that show until those files arrive.
 */
export function fontFaceCss({ origin, fonts }: FontFaceCssProps): string {
  const faces = FONT_FACES.map(({ family, weight, file, range }) =>
    fontFace({
      "font-family": `"${family}"`,
      src: `url("${origin}/assets/${fonts.get(file)?.hash ?? ""}/${file}")`,
      "font-weight": weight,
      "font-display": "swap",
      "unicode-range": range,
    }),
  );
  return [...faces, ...FALLBACK_FACES.map((face) => fallbackCss(face))].join("\n");
}
