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
