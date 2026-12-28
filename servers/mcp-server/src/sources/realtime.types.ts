/** Normalised real-time stop visit (one vehicle expected at one stop). */
export type StopVisit = {
  stopCode: string;
  /** Public line number (for trains: the train number). */
  lineNumber?: string;
  /** SIRI LineRef == GTFS route_id. */
  lineRef?: string;
  directionRef?: string;
  operatorRef?: string;
  destinationStopCode?: string;
  /** Expected arrival at the stop (real-time prediction). */
  expectedArrival?: Date;
  /** Planned arrival at the stop, when the provider reports it. */
  aimedArrival?: Date;
  /** Planned departure time of this trip from its origin. */
  originAimedDeparture?: Date;
  vehicleRef?: string;
  vehicleLocation?: { lat: number; lon: number };
  distanceFromStopMeters?: number;
  /** Trip identifier (SIRI DatedVehicleJourneyRef / GTFS trip). */
  tripRef?: string;
  /** When the operator recorded this prediction. */
  recordedAt?: Date;
  /** SIRI ArrivalStatus / DepartureStatus: onTime, early, delayed, cancelled, arrived, noReport. */
  status?: string;
  /** Live platform (SIRI ArrivalPlatformName), mainly for trains. */
  platform?: string;
  /** The time is the timetable's, listed because no live data could estimate it. */
  fromTimetable?: boolean;
};

/** Why live arrivals gave way to planned times. */
export type LiveBehind = {
  /** When the newest position on the stop's lines was recorded; undefined when none came. */
  newestPosition?: Date;
  /** The live source did not answer (in time). */
  unavailable?: boolean;
};

export type StopMonitoringResult = {
  stopCode: string;
  visits: StopVisit[];
  responseTime: Date;
  provider: string;
  /** How to read these visits, when it differs from live SIRI predictions (estimates). */
  note?: string;
  /**
   * Set when the live data was too old (or missing) to estimate from, so the
   * visits are planned timetable times: when the newest position was recorded.
   */
  liveBehind?: LiveBehind;
};

export type GetStopVisitsProps = {
  stopCode: string;
  previewMinutes: number;
  lineRef?: string;
  /** The only lines wanted. Stride, which is read line by line, skips the rest; SIRI and curlbus return them all. */
  lineRefs?: string[];
};

export type RealtimeProvider = {
  readonly name: string;
  getStopVisits(options: GetStopVisitsProps): Promise<StopMonitoringResult>;
};
