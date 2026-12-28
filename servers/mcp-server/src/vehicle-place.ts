import { haversine, placeOnSegment } from "./util/geo.ts";
import type {
  LegPlace,
  PlaceOnLegProps,
  PlaceVehicleProps,
  VehiclePlace,
} from "./vehicle-place.types.ts";

/**
 * A vehicle farther than this from its trip (the straight lines between its
 * stops, so a train between two far-apart stations is still on it) is off its
 * route: a depot, or bad GPS.
 */
const MAX_OFF_ROUTE_METERS = 3000;
/** Within this of a stop, a vehicle is at the stop. */
const AT_STOP_METERS = 100;
/** Legs this close to the nearest one are as likely: a street the line uses twice, a loop's two ends. */
const SAME_PLACE_METERS = 100;

/** Where a position falls on the leg between two stops. */
function placeOnLeg({ position, from, fromIndex, to, toIndex }: PlaceOnLegProps): LegPlace {
  const { meters, along } = placeOnSegment({ point: position, from, to });
  const toFrom = haversine({ from: position, to: from });
  const toTo = haversine({ from: position, to });
  if (Math.min(toFrom, toTo) <= AT_STOP_METERS) {
    return toTo < toFrom
      ? { index: toIndex, atStop: true, seconds: to.seconds, meters }
      : { index: fromIndex, atStop: true, seconds: from.seconds, meters };
  }
  return {
    index: along === 1 ? toIndex : fromIndex,
    atStop: false,
    seconds: from.seconds + along * (to.seconds - from.seconds),
    meters,
  };
}

/**
 * Where a vehicle is on its trip, and when the timetable has a vehicle there:
 * at a stop, or part of the way along the leg to the next one, so a train half
 * way between two stations 20 minutes apart is 10 minutes from either. Where
 * the line passes the same place twice, the pass nearest to the timetable
 * counts. Undefined when the vehicle is off the route.
 */
export function placeVehicle({
  points,
  position,
  elapsedSeconds,
}: PlaceVehicleProps): VehiclePlace | undefined {
  const known = points.flatMap((point, index) => (point ? [{ point, index }] : []));
  const legs = known.slice(1).map(({ point, index }, previous) =>
    placeOnLeg({
      position,
      from: known[previous].point,
      fromIndex: known[previous].index,
      to: point,
      toIndex: index,
    }),
  );
  const nearest = Math.min(...legs.map((leg) => leg.meters));
  // Also when no leg is known: the smallest of nothing is Infinity.
  if (nearest > MAX_OFF_ROUTE_METERS) {
    return undefined;
  }
  const [best] = legs
    .filter((leg) => leg.meters <= nearest + SAME_PLACE_METERS)
    .toSorted(
      (first, second) =>
        Math.abs(first.seconds - elapsedSeconds) - Math.abs(second.seconds - elapsedSeconds),
    );
  return { index: best.index, atStop: best.atStop, seconds: best.seconds };
}
