import type { TransitService } from "../service.ts";

/** What a line's map is drawn from: the line, the day, and the view's language. */
export type LineMapArgs = { line_ref: string; date?: string; language?: "he" | "en" };

/** The service calls a line's map needs (a fake in tests). */
export type LineMapService = Pick<TransitService, "getLineStops" | "getLineVehicles">;

export type LineMapProps = { service: LineMapService; args: LineMapArgs };
