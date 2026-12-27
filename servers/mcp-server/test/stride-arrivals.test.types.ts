import type { StrideSiriRoute, StrideVehicleLocation } from "../src/sources/stride.types.ts";

export type LocationProps = {
  vehicle: string;
  lat: number;
  lon: number;
  recordedAt: Date;
  start: Date;
};

export type StrideCalls = { routes: number; locations: number };

export type MakeProviderProps = {
  rows: StrideVehicleLocation[];
  now: Date;
  /** A clock that moves, in place of `now`. */
  clock?: () => Date;
  /** Stride's line list for this call; undefined answers line 100's id at once. */
  siriRoutes?: () => Promise<StrideSiriRoute[]> | undefined;
};

export type StopProps = { id: string; lat: number };
