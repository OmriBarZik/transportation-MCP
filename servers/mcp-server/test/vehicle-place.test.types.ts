import type { VehiclePlace } from "../src/vehicle-place.types.ts";

export type PlaceCase = {
  name: string;
  lat: number;
  lon?: number;
  elapsedSeconds: number;
  place: VehiclePlace;
};
