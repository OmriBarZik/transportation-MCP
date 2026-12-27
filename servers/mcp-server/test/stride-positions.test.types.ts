import type { StrideClient } from "../src/sources/stride.ts";

export type RowProps = {
  vehicle: string;
  recordedAt: Date;
  /** Line ref; 100 by default. */
  lineRef?: number;
};

/** A fake Stride: its answer for each call, and the calls it got (route ids asked per call). */
export type FakeStride = {
  stride: Pick<StrideClient, "recentLocations">;
  calls: number[][];
};
