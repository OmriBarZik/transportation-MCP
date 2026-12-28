import type { LatLon } from "./util/geo.types.ts";

/** One stop of a trip: where it is, and its planned time in seconds after the first stop. */
export type TripPoint = LatLon & { seconds: number };

export type PlaceVehicleProps = {
  /** The trip's stops in order; undefined where a stop's position is unknown. */
  points: (TripPoint | undefined)[];
  position: LatLon;
  /** When the position was recorded, in seconds after the trip's planned start (negative before it). */
  elapsedSeconds: number;
};

/** Where a vehicle is on its trip. */
export type VehiclePlace = {
  /** Index of the last stop it reached. */
  index: number;
  /** It is at that stop, not on its way to the next. */
  atStop: boolean;
  /** Where the timetable has a vehicle at this place, in seconds after the first stop. */
  seconds: number;
};

/** A place on one leg of the trip, and how far the vehicle is from it. */
export type LegPlace = VehiclePlace & { meters: number };

export type PlaceOnLegProps = {
  position: LatLon;
  from: TripPoint;
  fromIndex: number;
  to: TripPoint;
  toIndex: number;
};
