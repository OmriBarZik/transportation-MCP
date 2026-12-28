import { type } from "arktype";
import { israelDate } from "../util/time.ts";
import { lineRef, serviceDate, viewLanguage } from "./shared.ts";
import type { JsonObject } from "../service.types.ts";
import type { LineMapProps } from "./line-map.types.ts";

/** Oldest position worth drawing as where a vehicle is now: the same ten minutes arrivals are estimated from. */
const VEHICLE_MINUTES = 10;

/** Input of the tool that shows a line's map, and of the view's own refresh. */
export const lineMapInput = type({
  line_ref: lineRef,
  "date?": serviceDate,
  "language?": viewLanguage,
});

/** Where the line's vehicles are now. The stops are worth showing without them, so a failure only says so. */
async function vehiclesNow({ service, args }: LineMapProps): Promise<JsonObject> {
  try {
    const { now, vehicles } = await service.getLineVehicles({
      line_ref: args.line_ref,
      minutes_back: VEHICLE_MINUTES,
    });
    return { now, vehicles };
  } catch {
    return { live_data_unavailable: true };
  }
}

/** A line's stops in order and, for today, its vehicles, for the view to draw. */
export async function lineMap({ service, args }: LineMapProps): Promise<JsonObject> {
  const isToday = args.date === undefined || args.date === israelDate(new Date());
  const [stops, vehicles] = await Promise.all([
    service.getLineStops({ line_ref: args.line_ref, date: args.date }),
    isToday ? vehiclesNow({ service, args }) : {},
  ]);
  return { ...stops, ...vehicles, view_language: args.language };
}
