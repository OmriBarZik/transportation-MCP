/** A point in degrees. */
export type LatLon = { lat: number; lon: number };

export type HaversineProps = { from: LatLon; to: LatLon };
