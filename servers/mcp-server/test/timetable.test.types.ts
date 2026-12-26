/** A stop, the stop to reach, and the departures expected: [time, arrival there, ride minutes]. */
export type ToStopCase = { from: string; to: string; times: [string, string, number][] };
