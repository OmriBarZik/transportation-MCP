import { COMPONENT_CSS, FONT_FACES, MINUTE_CSS, colorCss, loadFonts } from "@transit/brand";

/** The brand's fonts, inside the stylesheet: a picture never waits for a font, or misses one. */
async function fontCss(): Promise<string> {
  const fonts = await loadFonts();
  return FONT_FACES.map(({ family, weight, file, range }) => {
    const data = Buffer.from(fonts.get(file)?.body ?? []).toString("base64");
    return `@font-face { font-family: "${family}"; font-weight: ${weight}; unicode-range: ${range}; src: url("data:font/woff2;base64,${data}"); }`;
  }).join("\n");
}

// The very colours, fonts and component styles the website and the views are built with.
process.stdout.write(
  [await fontCss(), colorCss({ dark: "attribute" }), COMPONENT_CSS, MINUTE_CSS].join("\n"),
);
