import type { TransitService } from "../service.ts";
import type { GetRouteTimesProps } from "../service.types.ts";

/** What the routes view is drawn from: the ways, the words over them, and the assistant's pick. */
export type RoutesViewArgs = GetRouteTimesProps & {
  from: string;
  to: string;
  pick?: { way: number; reason?: string };
  language?: "he" | "en";
};

/** The service call the view needs (a fake in tests). */
export type RoutesService = Pick<TransitService, "getRouteTimes">;

export type RoutesViewProps = { service: RoutesService; args: RoutesViewArgs };
