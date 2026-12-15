/** Normalised real-time stop visit (one vehicle expected at one stop). */
export interface StopVisit {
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
  status?: string;
}

export interface StopMonitoringResult {
  stopCode: string;
  visits: StopVisit[];
  responseTime: Date;
  provider: string;
}

export interface RealtimeProvider {
  readonly name: string;
  getStopVisits(stopCode: string, opts: { previewMinutes: number; lineRef?: string }): Promise<StopMonitoringResult>;
}

export class StopNotFoundError extends Error {}
