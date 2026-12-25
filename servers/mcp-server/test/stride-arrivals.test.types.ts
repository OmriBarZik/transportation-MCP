import type { StrideVehicleLocation } from "../src/sources/stride.types.ts";

export type LocationProps = {
  vehicle: string;
  lat: number;
  lon: number;
  recordedAt: Date;
  start: Date;
};

export type StrideCalls = { routes: number; locations: number };

export type MakeProviderProps = { rows: StrideVehicleLocation[]; now: Date };

export type StopProps = { id: string; lat: number };
