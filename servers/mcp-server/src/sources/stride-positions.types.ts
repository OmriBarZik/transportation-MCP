import type { StrideClient } from "./stride.ts";
import type { StrideVehicleLocation } from "./stride.types.ts";

/** A line as Stride knows it: its GTFS route_id (SIRI LineRef) and Stride's ids for it. */
export type StrideLine = { lineRef: string; siriRouteIds: number[] };

export type StridePositionsProps = {
  stride: Pick<StrideClient, "recentLocations">;
  /** The clock (tests). */
  now?: () => Date;
  /** How often the lines asked about lately are read again; 0 turns the background reads off (tests). */
  pollIntervalMs?: number;
  /** Longest a request waits for newer positions when it has older ones to answer with. */
  waitMs?: number;
  /** Longest a request waits for a line never read before it gives up (the read goes on). */
  coldWaitMs?: number;
};

/** What the store holds for one line. */
export type LineState = {
  /** Newest position of each trip of the line, by `journey|vehicle`. */
  trips: Map<string, StrideVehicleLocation>;
  /** When its positions were last read from Stride (ms); 0 when never. */
  fetchedAt: number;
  /** When a request last asked for it (ms). */
  askedAt: number;
  siriRouteIds: number[];
};

export type FetchLinesProps = { lines: StrideLine[]; now: number };

export type StoreRowsProps = { lines: StrideLine[]; rows: StrideVehicleLocation[]; now: number };

export type SettleWithinProps = { promise: Promise<unknown>; ms: number };

export type RememberProps = { line: StrideLine; now: number };
