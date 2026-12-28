/** A stop, the stop to reach, and the departures expected: [time, arrival there, ride minutes]. */
export type ToStopCase = { from: string; to: string; times: [string, string, number][] };

/** Which run get_trip finds: its arguments and the run's first and last planned times. */
export type FindTripCase = {
  name: string;
  args: { line_ref: string; stop_code?: string; time?: string; date?: string };
  date: string;
  departs: string;
  arrives: string;
};

export type NoTripCase = {
  name: string;
  args: { line_ref: string; stop_code?: string; time?: string; date?: string };
  message: RegExp;
};

/** A vehicle of line 347 (route 10933), as Stride records it. */
export type VehicleProps = { lat: number; lon: number; recordedAt: string; start: string };

export type EmptyNearbyCase = { name: string; at: { lat: number; lon: number }; note: RegExp };
