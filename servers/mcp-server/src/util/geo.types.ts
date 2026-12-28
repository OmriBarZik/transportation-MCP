/** A point in degrees. */
export type LatLon = { lat: number; lon: number };

export type HaversineProps = { from: LatLon; to: LatLon };

export type DistanceToSegmentProps = { point: LatLon; from: LatLon; to: LatLon };

/** Where a point falls on a segment. */
export type SegmentPlace = {
  /** Distance from the point to the segment, in metres. */
  meters: number;
  /** How far along the segment the nearest place is: 0 at `from`, 1 at `to`. */
  along: number;
};
