import type { NearbyStop, NearestStopsProps } from "./nearby.types.ts";

/**
 * Each line at the nearest stop where it can be boarded, and only the stops
 * that takes: the stop across the street has the other direction, but the
 * next stop down the road mostly has the same lines again.
 */
export function nearestStopPerLine({ stops, maxStops }: NearestStopsProps): NearbyStop[] {
  const taken = new Set<string>();
  const chosen: NearbyStop[] = [];
  for (const { stop, lineRefs } of stops) {
    const added = new Set([...lineRefs].filter((lineRef) => !taken.has(lineRef)));
    if (added.size > 0 && chosen.length < maxStops) {
      chosen.push({ stop, lineRefs: added });
      for (const lineRef of added) {
        taken.add(lineRef);
      }
    }
  }
  return chosen;
}
