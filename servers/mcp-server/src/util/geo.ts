import type { DistanceToSegmentProps, HaversineProps, SegmentPlace } from "./geo.types.ts";

const EARTH_RADIUS_METERS = 6_371_000;

/** Degrees to radians. */
function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance between two coordinates, in metres. */
export function haversine({ from, to }: HaversineProps): number {
  const deltaLat = toRadians(to.lat - from.lat);
  const deltaLon = toRadians(to.lon - from.lon);
  const chord =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(chord));
}

/**
 * Where a point falls on the straight line between two others. Projects onto a flat plane around the segment, which is plenty for the few
 * kilometres between two stops (or tens between two stations).
 */
export function placeOnSegment({ point, from, to }: DistanceToSegmentProps): SegmentPlace {
  const metersPerDegreeLat = (Math.PI * EARTH_RADIUS_METERS) / 180;
  const metersPerDegreeLon = metersPerDegreeLat * Math.cos(toRadians((from.lat + to.lat) / 2));
  const segmentX = (to.lon - from.lon) * metersPerDegreeLon;
  const segmentY = (to.lat - from.lat) * metersPerDegreeLat;
  const pointX = (point.lon - from.lon) * metersPerDegreeLon;
  const pointY = (point.lat - from.lat) * metersPerDegreeLat;
  const lengthSquared = segmentX ** 2 + segmentY ** 2;
  const along =
    lengthSquared === 0
      ? 0
      : Math.min(1, Math.max(0, (pointX * segmentX + pointY * segmentY) / lengthSquared));
  return { meters: Math.hypot(pointX - along * segmentX, pointY - along * segmentY), along };
}
