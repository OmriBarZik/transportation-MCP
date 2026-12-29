import BASE_CSS from "./base.css" with { type: "text" };
import CONTROLS_CSS from "./controls.css" with { type: "text" };
import ROW_CSS from "./row.css" with { type: "text" };
import SCALE_CSS from "./scale.css" with { type: "text" };
import STOCK_CSS from "./stock.css" with { type: "text" };
import STRIP_CSS from "./strip.css" with { type: "text" };

export { escapeHtml } from "./html.ts";
export { scaleHtml, scaleLabels } from "./scale.ts";
export { stripHtml, stripMarks } from "./strip.ts";
export type { ScaleLabel, ScaleProps } from "./scale.types.ts";
export type { StripMark, StripProps } from "./strip.types.ts";

/** The styles of every shared component, for the website's stylesheet and the view's. */
export const COMPONENT_CSS: string = [
  BASE_CSS,
  STOCK_CSS,
  STRIP_CSS,
  SCALE_CSS,
  ROW_CSS,
  CONTROLS_CSS,
].join("\n");

/**
 * A class for each minute of the hour, for HTML drawn on a server: the
 * website's policy allows no inline style. The views set `--m` themselves.
 */
export const MINUTE_CSS: string = Array.from(
  { length: 61 },
  (_empty, minute) => `.m${minute} { --m: ${minute}; }`,
).join("\n");
