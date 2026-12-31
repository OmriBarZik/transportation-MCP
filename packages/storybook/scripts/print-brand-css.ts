import { FONT_FACES, MINUTE_CSS, TOKENS_CSS, loadFonts } from "@transit/brand";
import { Glob } from "bun";

const BRAND = new URL("../../brand/src/", import.meta.url).pathname;

/** Every stylesheet of the brand but the fonts' and the tokens', which come first. No rule depends on their order. */
async function brandCss(): Promise<string> {
  const files = [
    ...["base", "stock", "age"].map((name) => `tokens/${name}.css`),
    ...[...new Glob("{atoms,molecules,organisms}/*/*.css").scanSync(BRAND)].toSorted(),
  ];
  const sheets = await Promise.all(files.map(async (file) => await Bun.file(BRAND + file).text()));
  return sheets.join("\n");
}

/** The brand's fonts, inside the stylesheet: a picture never waits for a font, or misses one. */
async function fontCss(): Promise<string> {
  const fonts = await loadFonts();
  return FONT_FACES.map(({ family, weight, file, range }) => {
    const data = Buffer.from(fonts.get(file)?.body ?? []).toString("base64");
    return `@font-face { font-family: "${family}"; font-weight: ${weight}; unicode-range: ${range}; src: url("data:font/woff2;base64,${data}"); }`;
  }).join("\n");
}

// The very tokens, fonts and component styles the website and the views are built with.
process.stdout.write([await fontCss(), TOKENS_CSS, await brandCss(), MINUTE_CSS].join("\n"));
