import type { ColorCssProps, Palette } from "./colors.types.ts";

/**
 * The colours, light. The stock (ticket colour) is the mode: pink bus, blue train,
 * green light rail, with black ink in both themes. A time's colour is the age of its
 * data, never how late the vehicle is.
 */
export const LIGHT: Palette = {
  "stock-bus": "#f5a3b5",
  "stock-rail": "#94c5ec",
  "stock-light-rail": "#9fd8ac",
  ink: "#000000",
  page: "#ffffff",
  text: "#000000",
  muted: "#595959",
  rule: "#c9c9c9",
  "time-live": "#0b7a34",
  "time-aging": "#a84b00",
  "time-old": "#c4122f",
};

/** What changes in the dark: the page and the words on it, not the stock or its ink. */
export const DARK: Palette = {
  page: "#1b1b1b",
  text: "#f7f7f7",
  muted: "#b3b3b3",
  rule: "#474747",
  "time-live": "#5fd38a",
  "time-aging": "#ffab52",
  "time-old": "#ff8c96",
};

/** CSS custom properties for a palette, one per line. */
function declarations(palette: Palette): string {
  return Object.entries(palette)
    .map(([name, value]) => `  --${name}: ${value};`)
    .join("\n");
}

/**
 * The colour rules both the website and the view start from: light on `:root`,
 * then dark, then more contrast where the system asks for it.
 */
export function colorCss({ dark }: ColorCssProps): string {
  const darkRule =
    dark === "media"
      ? `@media (prefers-color-scheme: dark) {\n:root {\n${declarations(DARK)}\n}\n}`
      : `[data-theme="dark"] {\n${declarations(DARK)}\n}`;
  return `:root {\n${declarations(LIGHT)}\n}
${darkRule}
@media (prefers-contrast: more) {
:root {
  --muted: var(--text);
  --rule: var(--text);
}
}`;
}
