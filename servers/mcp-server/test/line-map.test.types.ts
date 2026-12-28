import type { LineMapArgs } from "../src/tools/line-map.types.ts";

/** What a line's map asked the service for. */
export type AskedForVehicles = { line_ref: string; minutes_back?: number };

export type FakeLinesProps = { fail?: boolean; asked?: AskedForVehicles[] };

export type LineMapDayCase = { name: string; args: LineMapArgs; asked: AskedForVehicles[] };
