import SHEET from "./viewports.css" with { type: "text" };

/** The normal text size, which the steps are written in. */
const REM = 16;

/** Where each step starts, in pixels at the normal text size: `VIEWPORTS.sm` is 576. */
export const VIEWPORTS: Readonly<Record<string, number>> = Object.fromEntries(
  [...SHEET.matchAll(/--(\w+) \(width >= (\d+)rem\)/g)].map(([, name = "", rem]) => [
    name,
    Number(rem) * REM,
  ]),
);
