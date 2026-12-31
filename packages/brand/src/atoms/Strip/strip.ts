import type { StripMark, StripProps } from "./strip.types.ts";

/** Every strip has these, so an hour can be read off it. */
const QUARTERS = [15, 30, 45];

/** The marks of a strip in drawing order: the quarters, the timetable, then the vehicles over both. */
export function stripMarks({ planned, live }: StripProps): StripMark[] {
  return [
    ...QUARTERS.map((minute): StripMark => ({ kind: "quarter", minute })),
    ...planned.map((minute): StripMark => ({ kind: "printed", minute })),
    ...live.map((minute): StripMark => ({ kind: "hole", minute })),
  ];
}

/**
 * A strip as HTML, for a page drawn on the server: the same element the views
 * use, already filled, so it shows without JavaScript. Each minute is a class,
 * since the website's policy allows no inline style.
 */
export function stripHtml(times: StripProps): string {
  const marks = stripMarks(times).map(({ kind, minute }) => `<i class="${kind} m${minute}"></i>`);
  return `<transit-strip aria-hidden="true">${marks.join("")}</transit-strip>`;
}
