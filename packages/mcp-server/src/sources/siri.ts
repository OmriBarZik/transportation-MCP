import { fetchJson } from "../util/http.ts";
import { parseTimestamp } from "../util/time.ts";
import type {
  RealtimeProvider,
  StopMonitoringResult,
  StopVisit,
  StopVisitsOptions,
} from "./realtime.types.ts";
import type { SiriJson } from "./siri.types.ts";

/** Read a SIRI scalar that may be wrapped as `{ value }` or a one-item array. */
function scalar(node: SiriJson): string | undefined {
  if (node === undefined || node === null) {
    return undefined;
  }
  if (Array.isArray(node)) {
    return scalar(node[0]);
  }
  if (typeof node === "object") {
    return scalar(node.value ?? node.Value ?? node._ ?? node["#text"]);
  }
  return String(node);
}

/** Read a SIRI list that may be a single object instead of an array. */
function list(node: SiriJson): SiriJson[] {
  if (node === undefined || node === null) {
    return [];
  }
  return Array.isArray(node) ? node : [node];
}

/** Convert one SIRI MonitoredStopVisit to the provider-neutral `StopVisit`. */
function toStopVisit(stopCode: string, monitoredVisit: SiriJson): StopVisit {
  const journey = monitoredVisit.MonitoredVehicleJourney ?? {};
  const call = journey.MonitoredCall ?? {};
  const lat = Number(scalar(journey.VehicleLocation?.Latitude));
  const lon = Number(scalar(journey.VehicleLocation?.Longitude));
  const distance = Number(scalar(call.DistanceFromStop));
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0);
  return {
    stopCode: scalar(call.StopPointRef) ?? scalar(monitoredVisit.MonitoringRef) ?? stopCode,
    lineNumber: scalar(journey.PublishedLineName),
    lineRef: scalar(journey.LineRef),
    directionRef: scalar(journey.DirectionRef),
    operatorRef: scalar(journey.OperatorRef),
    destinationStopCode: scalar(journey.DestinationRef),
    expectedArrival: parseTimestamp(
      scalar(call.ExpectedArrivalTime) ?? scalar(call.ExpectedDepartureTime),
    ),
    aimedArrival: parseTimestamp(scalar(call.AimedArrivalTime) ?? scalar(call.AimedDepartureTime)),
    originAimedDeparture: parseTimestamp(scalar(journey.OriginAimedDepartureTime)),
    vehicleRef: scalar(journey.VehicleRef),
    vehicleLocation: hasLocation ? { lat, lon } : undefined,
    distanceFromStopMeters: Number.isFinite(distance) ? distance : undefined,
    tripRef: scalar(journey.FramedVehicleJourneyRef?.DatedVehicleJourneyRef),
    recordedAt: parseTimestamp(scalar(monitoredVisit.RecordedAtTime)),
  };
}

/** Parse a MOT SIRI-SM JSON response; SIRI error conditions are thrown. */
export function parseSiriStopMonitoring(stopCode: string, body: SiriJson): StopMonitoringResult {
  const siri = body?.Siri ?? body?.siri ?? body;
  const delivery = siri?.ServiceDelivery ?? siri?.serviceDelivery;
  if (!delivery) {
    throw new Error("SIRI: response has no ServiceDelivery");
  }
  const visits: StopVisit[] = [];
  for (const stopDelivery of list(delivery.StopMonitoringDelivery)) {
    const errorText =
      scalar(stopDelivery?.ErrorCondition?.Description) ??
      scalar(stopDelivery?.ErrorCondition?.OtherError?.ErrorText);
    const failed = stopDelivery?.Status === false || stopDelivery?.Status === "false";
    if (failed && errorText) {
      throw new Error(`SIRI error: ${errorText}`);
    }
    for (const monitoredVisit of list(stopDelivery.MonitoredStopVisit)) {
      visits.push(toStopVisit(stopCode, monitoredVisit));
    }
  }
  return {
    stopCode,
    visits,
    responseTime: parseTimestamp(scalar(delivery.ResponseTimestamp)) ?? new Date(),
    provider: "MOT SIRI-SM (official)",
  };
}

/**
 * Direct client for the Ministry of Transport SIRI-SM (Stop Monitoring)
 * service: the official real-time feed that Moovit, HopOn, Google Maps and
 * the "Kol Kav" (*8787) line consume. It needs a free MOT API key, and
 * requests must come from the IP address registered with that key.
 * Docs (Hebrew): https://www.gov.il/he/departments/general/real_time_information_siri
 */
export class MotSiriProvider implements RealtimeProvider {
  readonly name = "siri";
  private readonly url: string;
  private readonly key: string;

  constructor(url: string, key: string) {
    this.url = url;
    this.key = key;
  }

  /** Live visits at one stop within `previewMinutes`. */
  async getStopVisits(stopCode: string, options: StopVisitsOptions): Promise<StopMonitoringResult> {
    const params = new URLSearchParams({
      Key: this.key,
      MonitoringRef: stopCode,
      PreviewInterval: `PT${Math.max(1, Math.round(options.previewMinutes))}M`,
      StopVisitDetailLevel: "normal",
    });
    if (options.lineRef) {
      params.set("LineRef", options.lineRef);
    }
    const body = await fetchJson(`${this.url}?${params.toString()}`, { timeoutMs: 20_000 });
    return parseSiriStopMonitoring(stopCode, body);
  }
}
