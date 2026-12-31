import type { ScaleLabel, ScaleProps } from "./scale.types.ts";

/** The labels over an hour of strips: now, the quarters, and the hour's end. */
export function scaleLabels({ now, hour }: ScaleProps): ScaleLabel[] {
  return [
    { text: now, minute: 0 },
    { text: "15", minute: 15 },
    { text: "30", minute: 30 },
    { text: "45", minute: 45 },
    { text: hour, minute: 60 },
  ];
}
