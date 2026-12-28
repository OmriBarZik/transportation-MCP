import type { StopSearchResult } from "./sources/gtfs-static.types.ts";

/** A stop near a point, with the lines riders can board there around now. */
export type NearbyStop = { stop: StopSearchResult; lineRefs: Set<string> };

export type NearestStopsProps = {
  /** Nearest first. */
  stops: NearbyStop[];
  maxStops: number;
};
