/** The words at the two ends of the hour, in the reader's language. */
export type ScaleProps = { now: string; hour: string };

/** One label on the scale, over its minute on the strips. */
export type ScaleLabel = { text: string; minute: number };
