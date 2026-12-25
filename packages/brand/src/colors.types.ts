/** A colour for each name, written as `--name` in CSS. */
export type Palette = Readonly<Record<string, string>>;

export type ColorCssProps = {
  /**
   * How the dark colours turn on: `media` follows the system (the website), and
   * `attribute` follows `data-theme="dark"` on the page (the view, whose host picks the theme).
   */
  dark: "media" | "attribute";
};
